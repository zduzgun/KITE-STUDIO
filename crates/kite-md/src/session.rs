use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, RwLock};

use kite_proto::{
    encode_trajectory_frame_with_metrics, MdAlignMode, MdAnalysisReport, MdAnalyzeRequest,
    MdBindingEnergyReport, MdBindingEnergyRequest, MdGeometrySeriesReport, MdGeometrySeriesRequest,
    MdSessionSummary,
};

use crate::analysis::{
    align_indices_for_mode, analyze_trajectory, compute_mass_weighted_rg_subset_opt,
    compute_rmsd_subset, compute_solute_masses, kabsch_transform_in_place, rg_selection_indices,
    unwrap_pbc_solute_coords,
};
use crate::error::MdError;
use crate::interactions::{compute_geometry_series, suggest_geometry_presets};
use crate::scoring::compute_binding_energy_builtin;
use crate::topology::MdTopology;
use crate::trajectory::{TrajectoryIndex, TrajectorySource};

/// Prepared single-frame coordinates & metrics aligned to the active reference frame.
#[derive(Debug, Clone)]
pub struct PreparedFrame {
    pub step: i32,
    pub time_ps: f32,
    pub aligned: bool,
    pub reference_frame: usize,
    pub rmsd_angstrom: Option<f32>,
    pub ligand_rmsd_angstrom: Option<f32>,
    pub rg_angstrom: Option<f32>,
    pub box_angstrom: Option<[f32; 9]>,
    pub coords_angstrom: Vec<f32>,
}

const MD_PREPARED_FRAME_CACHE_CAP: usize = 64;
const MD_SMOOTH_WINDOW_MAX: usize = 15;

fn md_align_key(mode: MdAlignMode) -> u8 {
    match mode {
        MdAlignMode::Ca => 0,
        MdAlignMode::Backbone => 1,
        MdAlignMode::None => 2,
    }
}

#[derive(Debug, Default)]
struct PreparedFrameCache {
    cap: usize,
    entries: std::collections::HashMap<(u8, usize, usize), std::sync::Arc<PreparedFrame>>,
    order: std::collections::VecDeque<(u8, usize, usize)>,
}

impl PreparedFrameCache {
    fn new(cap: usize) -> Self {
        let cap = cap.max(1);
        Self {
            cap,
            entries: std::collections::HashMap::with_capacity(cap),
            order: std::collections::VecDeque::with_capacity(cap),
        }
    }

    fn get(&self, key: (u8, usize, usize)) -> Option<std::sync::Arc<PreparedFrame>> {
        self.entries.get(&key).cloned()
    }

    fn insert(&mut self, key: (u8, usize, usize), frame: std::sync::Arc<PreparedFrame>) {
        if let std::collections::hash_map::Entry::Occupied(mut existing) = self.entries.entry(key) {
            existing.insert(frame);
            return;
        }
        while self.entries.len() >= self.cap {
            if let Some(oldest) = self.order.pop_front() {
                self.entries.remove(&oldest);
            } else {
                break;
            }
        }
        self.order.push_back(key);
        self.entries.insert(key, frame);
    }

    fn clear(&mut self) {
        self.entries.clear();
        self.order.clear();
    }
}

/// Streaming MD session holding parsed topology, O(1) trajectory byte index, and latest analytics cache.
#[derive(Debug)]
pub struct MdSession {
    pub session_id: String,
    pub topology: MdTopology,
    pub trajectory: TrajectoryIndex,
    /// Unwrapped Frame 0 solute coordinates used for canonical topology emission & geometry presets.
    pub ref_solute_coords: Vec<f32>,
    /// Active reference frame `(frame_index, unwrapped_solute_coords)` shared by player, movie & analytics (`KS-27`).
    active_reference: RwLock<(usize, Arc<Vec<f32>>)>,
    /// Precomputed per-solute-atom IUPAC atomic weights (amu) shared with `analyze_trajectory` (`KS-26`).
    solute_masses: Vec<f64>,
    pub strip_solvent: bool,
    pub ligand_res_override: Option<String>,
    last_report: RwLock<Option<MdAnalysisReport>>,
    /// Monotonic revision counter stamped on every cached `MdAnalysisReport` and advanced on invalidation (`KS-39`).
    report_revision_counter: AtomicU64,
    frame_cache: RwLock<PreparedFrameCache>,
}

impl MdSession {
    /// Opens a topology + trajectory file pair directly from disk for constant-memory streaming.
    pub fn open_files(
        session_id: String,
        topology_path: &Path,
        trajectory_path: Option<&Path>,
        strip_solvent: bool,
        ligand_res: Option<&str>,
    ) -> Result<Self, MdError> {
        Self::open_files_with_options(
            session_id,
            topology_path,
            trajectory_path,
            strip_solvent,
            ligand_res,
            None,
        )
    }

    /// Opens a topology + trajectory file pair from disk with optional active-site water retention.
    pub fn open_files_with_options(
        session_id: String,
        topology_path: &Path,
        trajectory_path: Option<&Path>,
        strip_solvent: bool,
        ligand_res: Option<&str>,
        keep_pocket_waters_angstrom: Option<f32>,
    ) -> Result<Self, MdError> {
        let traj_target = trajectory_path.unwrap_or(topology_path);
        let topology = MdTopology::from_file_with_options(
            topology_path,
            strip_solvent,
            ligand_res,
            keep_pocket_waters_angstrom,
        )?;
        let trajectory = TrajectoryIndex::open_path(traj_target)?;
        Self::finish_open(
            session_id,
            topology,
            trajectory,
            strip_solvent,
            ligand_res.map(str::to_string),
        )
    }

    /// Opens a streaming disk-backed trajectory using in-memory topology text (zero temporary files).
    pub fn open_with_disk_trajectory(
        session_id: String,
        topology_filename: &str,
        topology_text: &str,
        trajectory_path: &Path,
        strip_solvent: bool,
        ligand_res: Option<&str>,
    ) -> Result<Self, MdError> {
        let topology =
            MdTopology::from_text(topology_filename, topology_text, strip_solvent, ligand_res)?;
        let trajectory = TrajectoryIndex::open_path(trajectory_path)?;
        Self::finish_open(
            session_id,
            topology,
            trajectory,
            strip_solvent,
            ligand_res.map(str::to_string),
        )
    }

    /// Opens an in-memory MD session from uploaded topology text and raw trajectory bytes.
    pub fn open_memory(
        session_id: String,
        topology_filename: &str,
        topology_text: &str,
        trajectory_filename: Option<&str>,
        trajectory_bytes: Option<Vec<u8>>,
        strip_solvent: bool,
        ligand_res: Option<&str>,
    ) -> Result<Self, MdError> {
        Self::open_memory_with_options(
            session_id,
            topology_filename,
            topology_text,
            trajectory_filename,
            trajectory_bytes,
            strip_solvent,
            ligand_res,
            None,
        )
    }

    /// Opens an in-memory MD session with optional active-site water retention.
    #[allow(clippy::too_many_arguments)]
    pub fn open_memory_with_options(
        session_id: String,
        topology_filename: &str,
        topology_text: &str,
        trajectory_filename: Option<&str>,
        trajectory_bytes: Option<Vec<u8>>,
        strip_solvent: bool,
        ligand_res: Option<&str>,
        keep_pocket_waters_angstrom: Option<f32>,
    ) -> Result<Self, MdError> {
        let topology = MdTopology::from_text_with_options(
            topology_filename,
            topology_text,
            strip_solvent,
            ligand_res,
            keep_pocket_waters_angstrom,
        )?;
        let traj = match (trajectory_filename, trajectory_bytes) {
            (Some(name), Some(bytes)) if !bytes.is_empty() => {
                TrajectoryIndex::open_memory(name, Arc::new(bytes))?
            }
            _ => TrajectoryIndex::open_memory(
                topology_filename,
                Arc::new(topology_text.as_bytes().to_vec()),
            )?,
        };
        Self::finish_open(
            session_id,
            topology,
            traj,
            strip_solvent,
            ligand_res.map(str::to_string),
        )
    }

    /// Opens a detached MD session backed by topology reference coordinates and optional cached analytics.
    #[allow(clippy::too_many_arguments)]
    pub fn open_detached(
        session_id: String,
        topology_filename: &str,
        topology_text: &str,
        strip_solvent: bool,
        ligand_res: Option<&str>,
        traj_label: String,
        expected_sha256: String,
        expected_bytes: u64,
        traj_format: kite_proto::MdFormat,
        frame_count: usize,
        has_box: bool,
        time_range: (f32, f32, f32),
        cached_report: Option<MdAnalysisReport>,
    ) -> Result<Self, MdError> {
        let topology =
            MdTopology::from_text(topology_filename, topology_text, strip_solvent, ligand_res)?;
        let mut ref_frame_coords = vec![0.0f32; topology.total_atoms * 3];
        for (s_idx, atom) in topology.solute_atoms.iter().enumerate() {
            if let Some(&raw_idx) = topology.solute_to_raw.get(s_idx) {
                let off = raw_idx * 3;
                if off + 2 < ref_frame_coords.len() {
                    ref_frame_coords[off..off + 3].copy_from_slice(&atom.ref_xyz);
                }
            }
        }
        let traj = TrajectoryIndex::open_detached(
            traj_label,
            expected_sha256,
            expected_bytes,
            traj_format,
            topology.total_atoms,
            frame_count.max(1),
            has_box,
            time_range,
            ref_frame_coords,
            topology.raw_box_angstrom,
        );
        let session = Self::finish_open(
            session_id,
            topology,
            traj,
            strip_solvent,
            ligand_res.map(str::to_string),
        )?;
        session.set_last_report(cached_report);
        Ok(session)
    }

    fn finish_open(
        session_id: String,
        topology: MdTopology,
        trajectory: TrajectoryIndex,
        strip_solvent: bool,
        ligand_res_override: Option<String>,
    ) -> Result<Self, MdError> {
        if trajectory.natoms != topology.total_atoms {
            return Err(MdError::InvalidInput(format!(
                "atom count mismatch between topology ({}) and trajectory ({})",
                topology.total_atoms, trajectory.natoms
            )));
        }
        let raw0 = trajectory.read_raw_frame(0)?;
        let mut ref_solute_coords = topology.slice_solute_coords(&raw0.coords_angstrom)?;
        unwrap_pbc_solute_coords(&topology, &mut ref_solute_coords, raw0.box_angstrom);
        let solute_masses = compute_solute_masses(&topology);

        let active_ref_arc = Arc::new(ref_solute_coords.clone());
        Ok(Self {
            session_id,
            topology,
            trajectory,
            ref_solute_coords,
            active_reference: RwLock::new((0usize, active_ref_arc)),
            solute_masses,
            strip_solvent,
            ligand_res_override,
            last_report: RwLock::new(None),
            report_revision_counter: AtomicU64::new(0),
            frame_cache: RwLock::new(PreparedFrameCache::new(MD_PREPARED_FRAME_CACHE_CAP)),
        })
    }

    /// Returns lightweight UI metadata describing the opened MD session.
    pub fn summary(&self) -> MdSessionSummary {
        let (start_time_ps, end_time_ps, dt_ps) = self.trajectory.time_range();
        MdSessionSummary {
            session_id: self.session_id.clone(),
            title: self.topology.title.clone(),
            topology_format: self.topology.format,
            trajectory_format: self.trajectory.format,
            total_atoms: self.topology.total_atoms,
            solute_atoms: self.topology.solute_atoms.len(),
            protein_atoms: self.topology.protein_indices.len(),
            ligand_atoms: self.topology.ligand_indices.len(),
            metal_atoms: self.topology.metal_indices.len(),
            solvent_stripped: self.topology.solvent_stripped,
            frame_count: self.trajectory.frame_count,
            start_time_ps,
            end_time_ps,
            dt_ps,
            has_box: self.trajectory.has_box || self.topology.raw_box_angstrom.is_some(),
            chain_ids: self.topology.chain_ids.clone(),
            ligand_res: self.topology.ligand_res.clone(),
            metal_labels: self.topology.metal_labels.clone(),
            has_solvent_waters: !self.topology.water_oxygen_raw_indices.is_empty(),
            geometry_presets: suggest_geometry_presets(&self.topology, &self.ref_solute_coords),
        }
    }

    /// Computes a custom Distance (2 atoms), Angle (3 atoms), or Dihedral (4 atoms) time series & histogram.
    pub fn compute_geometry_series(
        &self,
        req: &MdGeometrySeriesRequest,
    ) -> Result<MdGeometrySeriesReport, MdError> {
        compute_geometry_series(
            &self.session_id,
            &self.topology,
            &self.trajectory,
            &self.ref_solute_coords,
            req,
        )
    }

    /// Emits canonical solute PDB records matching streamed coordinate indices `0..solute_atoms`.
    pub fn topology_pdb(&self) -> Result<String, MdError> {
        self.topology.emit_solute_pdb(&self.ref_solute_coords)
    }

    /// Returns the currently active 0-based reference frame index for alignment and live RMSD (`KS-27`).
    pub fn active_reference_frame(&self) -> usize {
        self.active_reference
            .read()
            .map(|g| g.0)
            .unwrap_or(0)
    }

    /// Resolves unwrapped solute reference coordinates for `ref_frame`, validating bounds.
    fn resolve_reference_coords(&self, ref_frame: usize) -> Result<Arc<Vec<f32>>, MdError> {
        let total = self.trajectory.frame_count;
        if ref_frame >= total {
            return Err(MdError::InvalidInput(format!(
                "reference_frame {ref_frame} is out of bounds for {total} frames (valid 0-based range: 0..={})",
                total.saturating_sub(1)
            )));
        }
        if let Ok(guard) = self.active_reference.read() {
            if guard.0 == ref_frame {
                return Ok(Arc::clone(&guard.1));
            }
        }
        if ref_frame == 0 {
            return Ok(Arc::new(self.ref_solute_coords.clone()));
        }
        let raw_ref = self.trajectory.read_raw_frame(ref_frame)?;
        let mut ref_solute = self.topology.slice_solute_coords(&raw_ref.coords_angstrom)?;
        unwrap_pbc_solute_coords(&self.topology, &mut ref_solute, raw_ref.box_angstrom);
        Ok(Arc::new(ref_solute))
    }

    /// Updates the session's active reference frame and clears stale cached frames when it changes (`KS-27`).
    pub fn set_active_reference_frame(&self, ref_frame: usize) -> Result<(), MdError> {
        let coords = self.resolve_reference_coords(ref_frame)?;
        let mut changed = false;
        if let Ok(mut guard) = self.active_reference.write() {
            if guard.0 != ref_frame {
                changed = true;
            }
            *guard = (ref_frame, coords);
        }
        if changed {
            if let Ok(mut cache) = self.frame_cache.write() {
                cache.clear();
            }
        }
        Ok(())
    }

    /// Reads, unwraps, optionally Kabsch-aligns one trajectory frame to the session's active reference,
    /// and computes live backbone RMSD, ligand RMSD, and mass-weighted Rg.
    pub fn read_prepared_frame(
        &self,
        frame_index: usize,
        align_mode: MdAlignMode,
    ) -> Result<PreparedFrame, MdError> {
        self.read_prepared_frame_for_ref(frame_index, align_mode, None)
    }

    /// Reads, unwraps, optionally Kabsch-aligns one trajectory frame to `reference_frame` (or the
    /// session's active reference when `None`), computing consistent backbone RMSD, ligand RMSD, and Rg (`KS-27`/`KS-28`).
    pub fn read_prepared_frame_for_ref(
        &self,
        frame_index: usize,
        align_mode: MdAlignMode,
        reference_frame: Option<usize>,
    ) -> Result<PreparedFrame, MdError> {
        let eff_ref = reference_frame.unwrap_or_else(|| self.active_reference_frame());
        let ref_coords = self.resolve_reference_coords(eff_ref)?;
        let raw = self.trajectory.read_raw_frame(frame_index)?;
        let mut solute = self.topology.slice_solute_coords(&raw.coords_angstrom)?;
        unwrap_pbc_solute_coords(&self.topology, &mut solute, raw.box_angstrom);

        let fit_idx = align_indices_for_mode(&self.topology, align_mode);
        let aligned = if !fit_idx.is_empty() {
            kabsch_transform_in_place(&ref_coords, &mut solute, fit_idx)
        } else {
            false
        };

        let bb_idx = if !self.topology.backbone_indices.is_empty() {
            &self.topology.backbone_indices
        } else if !self.topology.ca_indices.is_empty() {
            &self.topology.ca_indices
        } else {
            &self.topology.protein_indices
        };
        let rmsd_angstrom = compute_rmsd_subset(&ref_coords, &solute, bb_idx);
        let ligand_rmsd_angstrom = if self.topology.ligand_indices.is_empty() {
            None
        } else {
            compute_rmsd_subset(&ref_coords, &solute, &self.topology.ligand_indices)
        };
        let rg_idx = rg_selection_indices(&self.topology);
        let rg_angstrom = compute_mass_weighted_rg_subset_opt(&solute, rg_idx, &self.solute_masses);

        Ok(PreparedFrame {
            step: raw.step,
            time_ps: raw.time_ps,
            aligned,
            reference_frame: eff_ref,
            rmsd_angstrom,
            ligand_rmsd_angstrom,
            rg_angstrom,
            box_angstrom: raw.box_angstrom,
            coords_angstrom: solute,
        })
    }

    /// Reads an aligned single frame using the bounded in-memory LRU/FIFO cache against the active reference.
    pub fn read_prepared_frame_cached(
        &self,
        frame_index: usize,
        align_mode: MdAlignMode,
    ) -> Result<std::sync::Arc<PreparedFrame>, MdError> {
        self.read_prepared_frame_cached_for_ref(frame_index, align_mode, None)
    }

    /// Reads an aligned single frame for an explicit or active reference frame using the bounded cache.
    pub fn read_prepared_frame_cached_for_ref(
        &self,
        frame_index: usize,
        align_mode: MdAlignMode,
        reference_frame: Option<usize>,
    ) -> Result<std::sync::Arc<PreparedFrame>, MdError> {
        let eff_ref = reference_frame.unwrap_or_else(|| self.active_reference_frame());
        let key = (md_align_key(align_mode), eff_ref, frame_index);
        if let Ok(guard) = self.frame_cache.read() {
            if let Some(hit) = guard.get(key) {
                return Ok(hit);
            }
        }
        let prepared = std::sync::Arc::new(self.read_prepared_frame_for_ref(
            frame_index,
            align_mode,
            Some(eff_ref),
        )?);
        if let Ok(mut guard) = self.frame_cache.write() {
            guard.insert(key, std::sync::Arc::clone(&prepared));
        }
        Ok(prepared)
    }

    /// Reads an aligned frame optionally averaged across a symmetric VMD-style window `[i - w ..= i + w]`.
    pub fn read_smoothed_frame(
        &self,
        frame_index: usize,
        align_mode: MdAlignMode,
        smooth_window: usize,
    ) -> Result<std::sync::Arc<PreparedFrame>, MdError> {
        self.read_smoothed_frame_for_ref(frame_index, align_mode, smooth_window, None)
    }

    /// Reads an aligned & optionally smoothed frame relative to `reference_frame` (or active reference).
    pub fn read_smoothed_frame_for_ref(
        &self,
        frame_index: usize,
        align_mode: MdAlignMode,
        smooth_window: usize,
        reference_frame: Option<usize>,
    ) -> Result<std::sync::Arc<PreparedFrame>, MdError> {
        let total = self.trajectory.frame_count;
        if frame_index >= total {
            return Err(MdError::InvalidInput(format!(
                "frame_index {frame_index} out of bounds (frame_count={total})"
            )));
        }
        let eff_ref = reference_frame.unwrap_or_else(|| self.active_reference_frame());
        let w = smooth_window.min(MD_SMOOTH_WINDOW_MAX);
        let center = self.read_prepared_frame_cached_for_ref(frame_index, align_mode, Some(eff_ref))?;
        if w == 0 || total <= 1 {
            return Ok(center);
        }

        let lo = frame_index.saturating_sub(w);
        let hi = (frame_index + w).min(total - 1);
        let coord_len = center.coords_angstrom.len();
        let mut accum = vec![0.0f64; coord_len];
        let mut count = 0usize;
        for idx in lo..=hi {
            let f = if idx == frame_index {
                std::sync::Arc::clone(&center)
            } else {
                self.read_prepared_frame_cached_for_ref(idx, align_mode, Some(eff_ref))?
            };
            if f.coords_angstrom.len() == coord_len {
                for (acc, &val) in accum.iter_mut().zip(f.coords_angstrom.iter()) {
                    *acc += f64::from(val);
                }
                count += 1;
            }
        }

        let inv = if count > 0 { 1.0 / (count as f64) } else { 1.0 };
        Ok(std::sync::Arc::new(PreparedFrame {
            step: center.step,
            time_ps: center.time_ps,
            aligned: center.aligned,
            reference_frame: center.reference_frame,
            rmsd_angstrom: center.rmsd_angstrom,
            ligand_rmsd_angstrom: center.ligand_rmsd_angstrom,
            rg_angstrom: center.rg_angstrom,
            box_angstrom: center.box_angstrom,
            coords_angstrom: accum.into_iter().map(|v| (v * inv) as f32).collect(),
        }))
    }

    /// Encodes a smoothed (or raw if `smooth_window == 0`) MD frame into a binary `TrajectoryFrame` packet.
    pub fn read_frame_packet_smoothed(
        &self,
        frame_index: usize,
        align_mode: MdAlignMode,
        smooth_window: usize,
        request_id: u64,
    ) -> Result<Vec<u8>, MdError> {
        self.read_frame_packet_smoothed_for_ref(frame_index, align_mode, smooth_window, None, request_id)
    }

    /// Encodes a smoothed MD frame for an explicit or active `reference_frame`, including ligand RMSD metadata.
    pub fn read_frame_packet_smoothed_for_ref(
        &self,
        frame_index: usize,
        align_mode: MdAlignMode,
        smooth_window: usize,
        reference_frame: Option<usize>,
        request_id: u64,
    ) -> Result<Vec<u8>, MdError> {
        let f = self.read_smoothed_frame_for_ref(
            frame_index,
            align_mode,
            smooth_window,
            reference_frame,
        )?;
        Ok(encode_trajectory_frame_with_metrics(
            request_id,
            frame_index as u32,
            self.trajectory.frame_count as u32,
            f.step,
            f.time_ps,
            f.aligned,
            f.rmsd_angstrom,
            f.ligand_rmsd_angstrom,
            f.rg_angstrom,
            f.reference_frame as u32,
            f.box_angstrom,
            &f.coords_angstrom,
        )?)
    }

    pub fn read_frame_packet(
        &self,
        frame_index: usize,
        align_mode: MdAlignMode,
        request_id: u64,
    ) -> Result<Vec<u8>, MdError> {
        self.read_frame_packet_smoothed_for_ref(frame_index, align_mode, 0, None, request_id)
    }

    /// Computes an empirical Vina binding energy curve across sampled MD frames or cluster medoids.
    pub fn compute_binding_energy_builtin(
        &self,
        req: &MdBindingEnergyRequest,
    ) -> Result<MdBindingEnergyReport, MdError> {
        let last = self.last_report();
        compute_binding_energy_builtin(
            &self.session_id,
            &self.topology,
            &self.trajectory,
            &self.ref_solute_coords,
            req,
            last.as_ref(),
        )
    }

    /// Exports top GROMOS conformational cluster medoids as a multi-MODEL canonical PDB file.
    pub fn export_cluster_medoids_pdb(
        &self,
        align_mode: MdAlignMode,
        max_clusters: usize,
    ) -> Result<(String, String, Vec<u8>), MdError> {
        let report = self.last_report().ok_or_else(|| {
            MdError::InvalidInput("run trajectory analytics before exporting cluster medoids".to_string())
        })?;
        self.export_cluster_medoids_pdb_for_report(&report, Some(align_mode), max_clusters)
    }

    /// Exports cluster medoids directly from a verified `MdAnalysisReport` snapshot (zero TOCTOU race, `KS-39`).
    pub fn export_cluster_medoids_pdb_for_report(
        &self,
        report: &MdAnalysisReport,
        align_mode_override: Option<MdAlignMode>,
        max_clusters: usize,
    ) -> Result<(String, String, Vec<u8>), MdError> {
        use std::fmt::Write as _;
        let align_mode = align_mode_override.unwrap_or(report.align_mode);
        let clustering = report.clustering.as_ref().ok_or_else(|| {
            MdError::InvalidInput("no GROMOS clustering results available in latest MD report".to_string())
        })?;
        if clustering.clusters.is_empty() {
            return Err(MdError::InvalidInput("clustering produced zero clusters".to_string()));
        }
        let mut out = String::with_capacity(65536);
        let _ = writeln!(
            out,
            "REMARK   1 KITE STUDIO GROMOS CLUSTER MEDOIDS (cutoff={:.2} A, clusters={})",
            clustering.cutoff_angstrom,
            clustering.clusters.len()
        );
        for c in clustering.clusters.iter().take(max_clusters.clamp(1, 10)) {
            let _ = writeln!(
                out,
                "REMARK   2 MODEL {:>2}: Cluster #{}, pop={:.1}% ({} frames), frame={}, time={:.2} ps, intra_rmsd={:.2} A",
                c.cluster_id,
                c.cluster_id,
                c.population_pct,
                c.size,
                c.medoid_frame_index + 1,
                c.medoid_time_ps,
                c.mean_intra_rmsd_angstrom
            );
            let _ = writeln!(out, "MODEL     {:>4}", c.cluster_id);
            let f = self.read_prepared_frame_for_ref(
                c.medoid_frame_index,
                align_mode,
                Some(report.reference_frame),
            )?;
            let snap = self.topology.emit_solute_pdb(&f.coords_angstrom)?;
            for line in snap.lines() {
                if line.starts_with("ATOM") || line.starts_with("HETATM") || line.starts_with("TER") {
                    out.push_str(line);
                    out.push('\n');
                }
            }
            out.push_str("ENDMDL\n");
        }
        out.push_str("END\n");
        let filename = format!("{}_cluster_medoids.pdb", self.session_id);
        Ok((filename, "chemical/x-pdb; charset=utf-8".to_string(), out.into_bytes()))
    }

    /// Emits a full canonical PDB snapshot of `frame_index` for Studio Render or docking handoff.
    pub fn snapshot_pdb(
        &self,
        frame_index: usize,
        align_mode: MdAlignMode,
    ) -> Result<String, MdError> {
        let f = self.read_prepared_frame(frame_index, align_mode)?;
        self.topology.emit_solute_pdb(&f.coords_angstrom)
    }

    /// Runs streaming RMSD/RMSF/Rg/SASA/H-bond/metal analytics, updates active reference frame (`KS-27`), and caches the latest report.
    pub fn analyze(&self, req: &MdAnalyzeRequest) -> Result<MdAnalysisReport, MdError> {
        if self.trajectory.is_detached() {
            return self.last_report().ok_or_else(|| {
                MdError::InvalidInput(
                    "External trajectory file is detached and no cached analysis report is available."
                        .to_string(),
                )
            });
        }
        match analyze_trajectory(&self.session_id, &self.topology, &self.trajectory, req) {
            Ok(mut report) => {
                let rev = self.report_revision_counter.fetch_add(1, Ordering::SeqCst) + 1;
                report.report_revision = Some(rev);
                // Keep player, frame cache, and movie HUD synchronized with the active analysis reference frame (KS-27).
                let _ = self.set_active_reference_frame(report.reference_frame);
                if let Ok(mut guard) = self.last_report.write() {
                    *guard = Some(report.clone());
                }
                Ok(report)
            }
            Err(err) => {
                // KS-29 / KS-39: Advance revision and clear stale cached report on failed/invalid analysis
                // without resetting the active player reference frame. Export MUST fail until valid re-analysis.
                let _ = self.report_revision_counter.fetch_add(1, Ordering::SeqCst);
                if let Ok(mut guard) = self.last_report.write() {
                    *guard = None;
                }
                Err(err)
            }
        }
    }

    /// Replaces the cached MD analysis report on this session (e.g. when restoring `.kiteproj`).
    pub fn set_last_report(&self, mut report: Option<MdAnalysisReport>) {
        if let Some(ref mut rep) = report {
            let rev = match rep.report_revision {
                Some(existing) if existing > 0 => {
                    let _ = self
                        .report_revision_counter
                        .fetch_max(existing, Ordering::SeqCst);
                    existing
                }
                _ => self.report_revision_counter.fetch_add(1, Ordering::SeqCst) + 1,
            };
            rep.report_revision = Some(rev);
            if !self.trajectory.is_detached() && rep.reference_frame < self.trajectory.frame_count {
                let _ = self.set_active_reference_frame(rep.reference_frame);
            }
        } else {
            let _ = self.report_revision_counter.fetch_add(1, Ordering::SeqCst);
        }
        if let Ok(mut guard) = self.last_report.write() {
            *guard = report;
        }
    }

    /// Returns the revision of the currently cached report, if any.
    pub fn last_report_revision(&self) -> Option<u64> {
        self.last_report
            .read()
            .ok()
            .and_then(|g| g.as_ref().and_then(|r| r.report_revision))
    }

    /// Returns the most recently computed analysis report for this session, if available.
    pub fn last_report(&self) -> Option<MdAnalysisReport> {
        self.last_report.read().ok().and_then(|g| g.clone())
    }

    pub fn source_label(&self) -> String {
        match &self.trajectory.source {
            TrajectorySource::Disk(p) => p.display().to_string(),
            TrajectorySource::Memory { label, .. }
            | TrajectorySource::DetachedExternal { label, .. } => label.clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kite_proto::MdFormat;

    #[test]
    fn detached_session_preserves_topology_frame0_and_cached_report() {
        let pdb = "\
ATOM      1  CA  ALA A   1       1.000   2.000   3.000  1.00  0.00           C
ATOM      2  N   ALA A   1       0.000   2.000   3.000  1.00  0.00           N
HETATM    3  O   HOH W   1      10.000  10.000  10.000  1.00  0.00           O
END
";
        let cached = MdAnalysisReport {
            session_id: "md_det_1".to_string(),
            align_mode: MdAlignMode::Ca,
            reference_frame: 0,
            analyzed_frames: 5,
            total_frames: 100,
            stride: 20,
            mean_backbone_rmsd_angstrom: 1.15,
            max_backbone_rmsd_angstrom: 1.45,
            mean_ligand_rmsd_angstrom: None,
            max_ligand_rmsd_angstrom: None,
            mean_rg_angstrom: 12.3,
            mean_sasa_angstrom2: None,
            mean_buried_sasa_angstrom2: None,
            compute_ms: 42,
            frames: Vec::new(),
            rmsf: Vec::new(),
            hbonds: Vec::new(),
            metals: Vec::new(),
            interaction_timeline: None,
            pca_fel: None,
            clustering: None,
            dccm: None,
            dssp_timeline: None,
            start_frame: None,
            end_frame: None,
            compute_sasa: None,
            sasa_max_samples: None,
            hbond_cutoff_angstrom: None,
            metal_cutoff_angstrom: None,
            cluster_cutoff_angstrom: None,
            fel_temperature_k: None,
            report_revision: Some(1),
        };

        let sess = MdSession::open_detached(
            "md_det_1".to_string(),
            "top.pdb",
            pdb,
            true,
            None,
            "missing.xtc".to_string(),
            "abc123".to_string(),
            9_000_000_000,
            MdFormat::Xtc,
            100,
            false,
            (0.0, 990.0, 10.0),
            Some(cached.clone()),
        )
        .expect("open_detached");

        assert!(sess.trajectory.is_detached());
        assert_eq!(sess.topology.source_filename, "top.pdb");
        assert!(sess.topology.raw_text.contains("ATOM      1  CA  ALA"));
        assert!(sess.trajectory.read_raw_frame(0).is_ok());
        assert!(sess.trajectory.read_raw_frame(1).is_err());

        let report = sess
            .analyze(&MdAnalyzeRequest {
                session_id: "md_det_1".to_string(),
                ..Default::default()
            })
            .expect("returns cached report");
        assert_eq!(report, cached);
    }
}
