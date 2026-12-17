// SPDX-License-Identifier: Apache-2.0
//! Pure-Rust, zero-GPL streaming Molecular Dynamics trajectory reader and analytics engine.

pub mod analysis;
pub mod compare;
pub mod dcd;
pub mod dssp;
pub mod dynamics;
pub mod edr;
pub mod error;
pub mod interactions;
pub mod pdb_traj;
pub mod scoring;
pub mod session;
pub mod topology;
pub mod trajectory;
pub mod xtc;

pub use analysis::{export_md_csv, kabsch_transform_in_place, unwrap_pbc_solute_coords, vdw_radius};
pub use compare::compare_md_reports;
pub use dcd::{index_dcd, read_dcd_frame, write_dcd};
pub use edr::{parse_gromacs_edr, parse_gromacs_xvg, parse_thermodynamics_bytes, parse_thermodynamics_file};
pub use error::MdError;
pub use interactions::{compute_geometry_series, suggest_geometry_presets};
pub use pdb_traj::{index_pdb_trajectory, read_pdb_trajectory_frame};
pub use scoring::{
    compute_binding_energy_builtin, finalize_binding_energy_report, score_frame_vina_empirical,
    select_scoring_frames,
};
pub use session::{MdSession, PreparedFrame};
pub use topology::{AtomRole, MdTopology};
pub use trajectory::{RawTrajectoryFrame, TrajectoryIndex, TrajectorySource};
pub use xtc::{index_xtc, read_xtc_frame, write_xtc_frame};
