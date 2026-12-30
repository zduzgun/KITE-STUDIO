// SPDX-License-Identifier: Apache-2.0
// Deterministic generator for KITE Studio's compact redistributable MD teaching fixture
// (`fixtures/samples/md/pocket_demo.{gro,xtc}` + `provenance.json`).
// Builds a clean 60-frame (3.0 ns) collective-mode teaching trajectory derived from PDB 3HTB
// (T4 Lysozyme L99A + JZ4) using `kite_md::write_xtc_frame`.

use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::PathBuf;

use kite_md::write_xtc_frame;
use serde_json::json;

struct PdbAtom {
    res_seq: i32,
    res_name: String,
    atom_name: String,
    x: f32,
    y: f32,
    z: f32,
    is_ligand: bool,
}

fn parse_3htb_clean(pdb_text: &str) -> Vec<PdbAtom> {
    let mut out = Vec::new();
    for line in pdb_text.lines() {
        let is_atom = line.starts_with("ATOM  ");
        let is_het = line.starts_with("HETATM");
        if (!is_atom && !is_het) || line.len() < 54 {
            continue;
        }
        let alt = line.as_bytes().get(16).copied().unwrap_or(b' ');
        if alt != b' ' && alt != b'A' {
            continue;
        }
        let res_name = line[17..20].trim().to_string();
        if is_het && res_name != "JZ4" {
            continue;
        }
        let atom_name = line[12..16].trim().to_string();
        let res_seq: i32 = line[22..26].trim().parse().unwrap_or(1);
        let x: f32 = line[30..38].trim().parse().unwrap_or(0.0);
        let y: f32 = line[38..46].trim().parse().unwrap_or(0.0);
        let z: f32 = line[46..54].trim().parse().unwrap_or(0.0);
        out.push(PdbAtom {
            res_seq,
            res_name,
            atom_name,
            x,
            y,
            z,
            is_ligand: is_het,
        });
    }
    out
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..");
    let pdb_path = root.join("fixtures").join("3HTB.pdb");
    let pdb_text = fs::read_to_string(&pdb_path)?;
    let atoms = parse_3htb_clean(&pdb_text);
    if atoms.is_empty() {
        return Err("No atoms parsed from fixtures/3HTB.pdb".into());
    }

    // Center coordinates inside a 64 x 64 x 64 A box so all atoms lie neatly in [10, 54] A
    let n = atoms.len() as f32;
    let cx: f32 = atoms.iter().map(|a| a.x).sum::<f32>() / n;
    let cy: f32 = atoms.iter().map(|a| a.y).sum::<f32>() / n;
    let cz: f32 = atoms.iter().map(|a| a.z).sum::<f32>() / n;
    let box_len_a = 64.0_f32;
    let shift_x = box_len_a * 0.5 - cx;
    let shift_y = box_len_a * 0.5 - cy;
    let shift_z = box_len_a * 0.5 - cz;

    let base_coords: Vec<[f32; 3]> = atoms
        .iter()
        .map(|a| [a.x + shift_x, a.y + shift_y, a.z + shift_z])
        .collect();

    // Ligand centroid for distance-weighted pocket breathing
    let lig_pts: Vec<[f32; 3]> = atoms
        .iter()
        .zip(base_coords.iter())
        .filter(|(a, _)| a.is_ligand)
        .map(|(_, c)| *c)
        .collect();
    let ln = lig_pts.len().max(1) as f32;
    let lcx: f32 = lig_pts.iter().map(|c| c[0]).sum::<f32>() / ln;
    let lcy: f32 = lig_pts.iter().map(|c| c[1]).sum::<f32>() / ln;
    let lcz: f32 = lig_pts.iter().map(|c| c[2]).sum::<f32>() / ln;

    // 1. Write GROMACS .gro topology (coordinates in nm)
    let mut gro = String::with_capacity(atoms.len() * 52 + 128);
    gro.push_str("KITE Studio MD Teaching Demo (3HTB T4 Lysozyme L99A/M102Q + JZ4 · Illustrative 3.0 ns)\n");
    gro.push_str(&format!("{:>5}\n", atoms.len()));
    for (idx, (atom, c)) in atoms.iter().zip(base_coords.iter()).enumerate() {
        let serial = (idx + 1) % 100000;
        let res_num = atom.res_seq % 100000;
        gro.push_str(&format!(
            "{:>5}{:<5}{:>5}{:>5}{:>8.3}{:>8.3}{:>8.3}\n",
            res_num,
            atom.res_name,
            atom.atom_name,
            serial,
            c[0] * 0.1,
            c[1] * 0.1,
            c[2] * 0.1,
        ));
    }
    let box_nm = box_len_a * 0.1;
    gro.push_str(&format!("{:>10.5}{:>10.5}{:>10.5}\n", box_nm, box_nm, box_nm));

    let fixtures_md = root.join("fixtures").join("samples").join("md");
    let public_md = root
        .join("apps")
        .join("shell-tauri")
        .join("public")
        .join("samples")
        .join("md");
    fs::create_dir_all(&fixtures_md)?;
    fs::create_dir_all(&public_md)?;

    let gro_path = fixtures_md.join("pocket_demo.gro");
    fs::write(&gro_path, gro.as_bytes())?;

    // 2. Write 60-frame compressed XTC trajectory (0.0 ps -> 2950.0 ps, dt = 50 ps)
    let n_frames = 60usize;
    let dt_ps = 50.0_f32;
    let box_angstrom = [box_len_a, 0.0, 0.0, 0.0, box_len_a, 0.0, 0.0, 0.0, box_len_a];
    let xtc_path = fixtures_md.join("pocket_demo.xtc");
    {
        let file = File::create(&xtc_path)?;
        let mut writer = BufWriter::new(file);

        for f in 0..n_frames {
            let t = f as f32 / (n_frames.saturating_sub(1).max(1) as f32);
            let time_ps = (f as f32) * dt_ps;
            let step = (f as i32) * 25_000;
            // Two distinct conformational basins + smooth thermal breathing so RMSD, PCA, Clusters & SID vary realistically
            let phase1 = (t * std::f32::consts::TAU * 1.5).sin();
            let phase2 = (t * std::f32::consts::TAU * 3.0 + 0.7).cos();
            let drift = (t * std::f32::consts::PI).sin(); // peaks around mid-trajectory (1.5 ns)
            let state_switch = if (22..=41).contains(&f) {
                (((f - 22) as f32 / 19.0) * std::f32::consts::PI).sin()
            } else {
                0.0
            };

            let mut coords = Vec::with_capacity(atoms.len() * 3);
            for (idx, (atom, base)) in atoms.iter().zip(base_coords.iter()).enumerate() {
                let mut x = base[0];
                let mut y = base[1];
                let mut z = base[2];

                let dx_l = x - lcx;
                let dy_l = y - lcy;
                let dz_l = z - lcz;
                let dist_lig = (dx_l * dx_l + dy_l * dy_l + dz_l * dz_l).sqrt();
                let res_f = atom.res_seq as f32;
                let atom_f = idx as f32;

                if atom.is_ligand {
                    // Compact ligand breathing + transient pocket excursion around frames 22..41
                    // (transiently weakens/modulates MET102 H-bond occupancy to ~70-85%!)
                    let lx = 0.28 * phase1 + 0.65 * state_switch + 0.08 * (atom_f * 1.7 + t * 18.0).sin();
                    let ly = 0.22 * phase2 - 0.50 * state_switch + 0.08 * (atom_f * 2.1 + t * 15.0).cos();
                    let lz = 0.18 * drift + 0.35 * state_switch + 0.06 * (atom_f * 1.3 + t * 21.0).sin();
                    x += lx;
                    y += ly;
                    z += lz;
                } else {
                    // Higher loop flexibility near N/C termini & F-helix lid (res 108..122), rigid core helices
                    let is_lid = (108..=122).contains(&atom.res_seq) || (20..=38).contains(&atom.res_seq);
                    let is_term = atom.res_seq <= 6 || atom.res_seq >= 156;
                    let amp = if is_term {
                        1.25
                    } else if is_lid {
                        0.85
                    } else if dist_lig < 7.0 {
                        0.32
                    } else {
                        0.45
                    };
                    let mode_a = (res_f * 0.19 + t * std::f32::consts::TAU).sin();
                    let mode_b = (res_f * 0.31 - t * std::f32::consts::TAU * 2.0).cos();
                    let micro = 0.07 * (atom_f * 0.73 + t * 25.0).sin();
                    // Gentle collective hinge breathing proportional to distance from center
                    let rad_scale = 0.012 * phase1;
                    x += (x - box_len_a * 0.5) * rad_scale + amp * (0.55 * mode_a + 0.35 * state_switch * if is_lid { 1.0 } else { 0.15 }) + micro;
                    y += (y - box_len_a * 0.5) * rad_scale + amp * (0.45 * mode_b - 0.25 * drift * if is_lid { 1.0 } else { 0.1 }) - micro;
                    z += (z - box_len_a * 0.5) * rad_scale + amp * (0.35 * phase2 + 0.20 * mode_a);
                }

                coords.extend_from_slice(&[x, y, z]);
            }
            write_xtc_frame(&mut writer, step, time_ps, box_angstrom, &coords, 1000.0)?;
        }
        writer.flush()?;
    }

    let xtc_bytes = fs::metadata(&xtc_path)?.len();
    let gro_bytes = fs::metadata(&gro_path)?.len();
    let provenance = json!({
        "id": "pocket_demo_3htb_md_v1",
        "provenance_tier": "ILLUSTRATIVE",
        "source_pdb": "3HTB",
        "system_name": "T4 Lysozyme L99A/M102Q + 2-Propylphenol (JZ4)",
        "ligand_res": "JZ4",
        "atom_count": atoms.len(),
        "frame_count": n_frames,
        "dt_ps": dt_ps,
        "duration_ps": (n_frames as f32 - 1.0) * dt_ps,
        "gro_bytes": gro_bytes,
        "xtc_bytes": xtc_bytes,
        "license": "Apache-2.0",
        "note": "Compact deterministic collective-mode teaching trajectory derived from PDB 3HTB for zero-install offline MD tutorial instruction (T5). All RMSD, RMSF, Rg, SASA, H-bond/SID, PCA/FEL, GROMOS clustering, and DSSP metrics are computed LIVE by Rust kite-md."
    });
    let prov_str = serde_json::to_string_pretty(&provenance)? + "\n";
    fs::write(fixtures_md.join("provenance.json"), &prov_str)?;

    // Stage identical redistributable copy under apps/shell-tauri/public/samples/md/
    fs::copy(&gro_path, public_md.join("pocket_demo.gro"))?;
    fs::copy(&xtc_path, public_md.join("pocket_demo.xtc"))?;
    fs::write(public_md.join("provenance.json"), &prov_str)?;

    println!(
        "Generated pocket_demo: atoms={}, frames={}, gro={} B, xtc={} B ({:.1} KiB)",
        atoms.len(),
        n_frames,
        gro_bytes,
        xtc_bytes,
        (xtc_bytes as f64) / 1024.0
    );
    Ok(())
}
