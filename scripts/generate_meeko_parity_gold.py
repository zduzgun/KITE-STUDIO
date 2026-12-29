#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""
Offline Stage 6 Calibration Reference Generator:
Generates `fixtures/validation/meeko_ad4_pdbqt_gold.json` using pinned official
RDKit + Meeko (Forli Lab, Apache-2.0) across N=150 chemically diverse FDA drugs
and medicinal-chemistry chemotypes.

Usage (outside runtime; strictly for offline calibration & gold fixture refresh):
    /tmp/meeko-calib-venv/bin/python scripts/generate_meeko_parity_gold.py
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import meeko
import rdkit
from meeko import MoleculePreparation, PDBQTWriterLegacy
from rdkit import Chem
from rdkit.Chem import AllChem

# 150 diverse FDA drugs & medicinal chemistry chemotypes spanning all AD4 atom types
# (A, C, N, NA, OA, S, SA, P, F, Cl, Br, I, B, HD) and functional groups.
# Format: (name, category, neutral_or_input_smiles, ph74_smiles_or_None_if_same)
LIGAND_PANEL: list[tuple[str, str, str, str | None]] = [
    # --- 1. FDA Kinase Inhibitors & Targeted Oncology (16) ---
    ("Imatinib", "kinase_piperazine", "Cc1ccc(NC(=O)c2ccc(CN3CCN(C)CC3)cc2)cc1Nc1nccc(-c2cccnc2)n1", "Cc1ccc(NC(=O)c2ccc(CN3CC[NH+](C)CC3)cc2)cc1Nc1nccc(-c2cccnc2)n1"),
    ("Erlotinib", "kinase_quinazoline", "COCCOc1cc2ncnc(Nc3cccc(C#C)c3)c2cc1OCCOC", None),
    ("Gefitinib", "kinase_morpholine", "COc1cc2ncnc(Nc3ccc(F)c(Cl)c3)c2cc1OCCCN1CCOCC1", "COc1cc2ncnc(Nc3ccc(F)c(Cl)c3)c2cc1OCCC[NH+]1CCOCC1"),
    ("Dasatinib", "kinase_thiazole", "Cc1cccc(Cl)c1NC(=O)c1cnc(Nc2cc(N3CCN(CCO)CC3)nc(C)n2)s1", "Cc1cccc(Cl)c1NC(=O)c1cnc(Nc2cc(N3CC[NH+](CCO)CC3)nc(C)n2)s1"),
    ("Sorafenib", "kinase_urea", "CNC(=O)c1cc(Oc2ccc(NC(=O)Nc3ccc(Cl)c(C(F)(F)F)c3)cc2)ccn1", None),
    ("Nilotinib", "kinase_imidazole", "Cc1cn(-c2cc(NC(=O)c3ccc(C)c(Nc4nccc(-c5cccnc5)n4)c3)cc(C(F)(F)F)c2)cn1", None),
    ("Lapatinib", "kinase_sulfone", "CS(=O)(=O)CCNCc1ccc(-c2ccc3ncnc(Nc4ccc(OCc5cccc(F)c5)c(Cl)c4)c3c2)o1", "CS(=O)(=O)CC[NH2+]Cc1ccc(-c2ccc3ncnc(Nc4ccc(OCc5cccc(F)c5)c(Cl)c4)c3c2)o1"),
    ("Osimertinib", "kinase_acrylamide", "C=CC(=O)Nc1cc(Nc2nccc(-c3cn(C)c4ccccc34)n2)c(OC)cc1N(C)CCN(C)C", "C=CC(=O)Nc1cc(Nc2nccc(-c3cn(C)c4ccccc34)n2)c(OC)cc1N(C)CC[NH+](C)C"),
    ("Crizotinib", "kinase_piperidine", "C[C@@H](Oc1cc(-c2cnn(C3CCNCC3)c2)cnc1N)c1c(Cl)ccc(F)c1Cl", "C[C@@H](Oc1cc(-c2cnn(C3CC[NH2+]CC3)c2)cnc1N)c1c(Cl)ccc(F)c1Cl"),
    ("Sunitinib", "kinase_oxindole", "CCN(CC)CCNC(=O)c1c(C)[nH]c(/C=C2\\C(=O)Nc3ccc(F)cc32)c1C", "CC[NH+](CC)CCNC(=O)c1c(C)[nH]c(/C=C2\\C(=O)Nc3ccc(F)cc32)c1C"),
    ("Vemurafenib", "kinase_sulfonamide", "CCCS(=O)(=O)Nc1ccc(F)c(C(=O)c2c[nH]c3ncc(-c4ccc(Cl)cc4)cc23)c1F", None),
    ("Ibrutinib", "kinase_btk", "C=CC(=O)N1CCC[C@@H](n2nc(-c3ccc(Oc4ccccc4)cc3)c3c(N)ncnc32)C1", None),
    ("Ruxolitinib", "kinase_nitrile", "N#CC[C@H](C1CCCC1)n1cc(-c2ncnc3[nH]ccc23)cn1", None),
    ("Tofacitinib", "kinase_jak", "C[C@@H]1CCN(C(=O)CC#N)C[C@@H]1N(C)c1ncnc2[nH]ccc12", None),
    ("Palbociclib", "kinase_pyridopyrimidine", "CC(=O)c1c(C)c2cnc(Nc3ccc(N4CCNCC4)cn3)nc2n(C2CCCC2)c1=O", "CC(=O)c1c(C)c2cnc(Nc3ccc(N4CC[NH2+]CC4)cn3)nc2n(C2CCCC2)c1=O"),
    ("Tamoxifen", "oncology_tertiary_amine", "CC/C(=C(\\c1ccccc1)c1ccc(OCCN(C)C)cc1)c1ccccc1", "CC/C(=C(\\c1ccccc1)c1ccc(OCC[NH+](C)C)cc1)c1ccccc1"),

    # --- 2. Carboxylic Acids, NSAIDs, Statins, Folates & Amino Acids (24) ---
    ("AceticAcid", "carboxylic_acid", "CC(=O)O", "CC(=O)[O-]"),
    ("BenzoicAcid", "carboxylic_acid", "O=C(O)c1ccccc1", "O=C([O-])c1ccccc1"),
    ("SalicylicAcid", "carboxylic_acid", "O=C(O)c1ccccc1O", "O=C([O-])c1ccccc1O"),
    ("Aspirin", "nsaid_acid", "CC(=O)Oc1ccccc1C(=O)O", "CC(=O)Oc1ccccc1C(=O)[O-]"),
    ("Ibuprofen", "nsaid_acid", "CC(C)Cc1ccc(C(C)C(=O)O)cc1", "CC(C)Cc1ccc(C(C)C(=O)[O-])cc1"),
    ("Naproxen", "nsaid_acid", "COc1ccc2cc(C(C)C(=O)O)ccc2c1", "COc1ccc2cc(C(C)C(=O)[O-])ccc2c1"),
    ("Diclofenac", "nsaid_acid", "O=C(O)Cc1ccccc1Nc1c(Cl)cccc1Cl", "O=C([O-])Cc1ccccc1Nc1c(Cl)cccc1Cl"),
    ("Indomethacin", "nsaid_indole_acid", "COc1ccc2c(c1)c(CC(=O)O)c(C)n2C(=O)c1ccc(Cl)cc1", "COc1ccc2c(c1)c(CC(=O)[O-])c(C)n2C(=O)c1ccc(Cl)cc1"),
    ("Methotrexate", "folate_dicarboxylate", "CN(Cc1cnc2nc(N)nc(N)c2n1)c1ccc(C(=O)N[C@@H](CCC(=O)O)C(=O)O)cc1", "CN(Cc1cnc2nc(N)nc(N)c2n1)c1ccc(C(=O)N[C@@H](CCC(=O)[O-])C(=O)[O-])cc1"),
    ("Atorvastatin", "statin_acid", "CC(C)c1c(C(=O)Nc2ccccc2)c(-c2ccccc2)c(-c2ccc(F)cc2)n1CC[C@@H](O)C[C@@H](O)CC(=O)O", "CC(C)c1c(C(=O)Nc2ccccc2)c(-c2ccccc2)c(-c2ccc(F)cc2)n1CC[C@@H](O)C[C@@H](O)CC(=O)[O-]"),
    ("ValproicAcid", "aliphatic_acid", "CCCC(CCC)C(=O)O", "CCCC(CCC)C(=O)[O-]"),
    ("NicotinicAcid", "hetero_acid", "O=C(O)c1cccnc1", "O=C([O-])c1cccnc1"),
    ("Furosemide", "diuretic_acid_sulfonamide", "NS(=O)(=O)c1cc(C(=O)O)c(NCc2ccco2)cc1Cl", "NS(=O)(=O)c1cc(C(=O)[O-])c(NCc2ccco2)cc1Cl"),
    ("Probenecid", "sulfonamide_acid", "CCCN(CCC)S(=O)(=O)c1ccc(C(=O)O)cc1", "CCCN(CCC)S(=O)(=O)c1ccc(C(=O)[O-])cc1"),
    ("PenicillinG", "beta_lactam_acid", "CC1(C)S[C@@H]2[C@H](NC(=O)Cc3ccccc3)C(=O)N2[C@H]1C(=O)O", "CC1(C)S[C@@H]2[C@H](NC(=O)Cc3ccccc3)C(=O)N2[C@H]1C(=O)[O-]"),
    ("Ciprofloxacin", "fluoroquinolone_zwit", "O=C(O)c1cn(C2CC2)c2cc(N3CCNCC3)c(F)cc2c1=O", "O=C([O-])c1cn(C2CC2)c2cc(N3CC[NH2+]CC3)c(F)cc2c1=O"),
    ("Lisinopril", "ace_inhibitor_zwit", "NCCCC[C@H](N[C@@H](CCc1ccccc1)C(=O)O)C(=O)N1CCC[C@H]1C(=O)O", "[NH3+]CCCC[C@H](N[C@@H](CCc1ccccc1)C(=O)[O-])C(=O)N1CCC[C@H]1C(=O)[O-]"),
    ("Cetirizine", "antihistamine_zwit", "O=C(O)COCCN1CCN(C(c2ccccc2)c2ccc(Cl)cc2)CC1", "O=C([O-])COCC[NH+]1CCN(C(c2ccccc2)c2ccc(Cl)cc2)CC1"),
    ("GABA", "amino_acid_zwit", "NCCCC(=O)O", "[NH3+]CCCC(=O)[O-]"),
    ("L_Alanine", "amino_acid_zwit", "C[C@H](N)C(=O)O", "C[C@H]([NH3+])C(=O)[O-]"),
    ("L_Glutamate", "amino_acid_acidic", "N[C@@H](CCC(=O)O)C(=O)O", "[NH3+][C@@H](CCC(=O)[O-])C(=O)[O-]"),
    ("L_Aspartate", "amino_acid_acidic", "N[C@@H](CC(=O)O)C(=O)O", "[NH3+][C@@H](CC(=O)[O-])C(=O)[O-]"),
    ("L_Lysine", "amino_acid_basic", "NCCCC[C@H](N)C(=O)O", "[NH3+]CCCC[C@H]([NH3+])C(=O)[O-]"),
    ("L_Cysteine", "amino_acid_thiol", "N[C@@H](CS)C(=O)O", "[NH3+][C@@H](CS)C(=O)[O-]"),

    # --- 3. Aliphatic Amines, Diamines, Piperazines & CNS Drugs (22) ---
    ("Ethylamine", "primary_amine", "CCN", "CC[NH3+]"),
    ("Diethylamine", "secondary_amine", "CCNCC", "CC[NH2+]CC"),
    ("Triethylamine", "tertiary_amine", "CCN(CC)CC", "CC[NH+](CC)CC"),
    ("Morpholine", "cyclic_amine", "C1COCCN1", "C1COCC[NH2+]1"),
    ("Piperidine", "cyclic_amine", "C1CCNCC1", "C1CC[NH2+]CC1"),
    ("Pyrrolidine", "cyclic_amine", "C1CCNC1", "C1CC[NH2+]C1"),
    ("N_Methylpiperazine", "diamine_piperazine", "CN1CCNCC1", "CN1CC[NH2+]CC1"),
    ("Ethylenediamine", "diamine_aliphatic", "NCCN", "[NH3+]CCN"),
    ("Fluoxetine", "cns_secondary_amine", "CNCCC(Oc1ccc(C(F)(F)F)cc1)c1ccccc1", "C[NH2+]CCC(Oc1ccc(C(F)(F)F)cc1)c1ccccc1"),
    ("Sertraline", "cns_secondary_amine", "CN[C@H]1CC[C@@H](c2ccc(Cl)c(Cl)c2)c2ccccc21", "C[NH2+][C@H]1CC[C@@H](c2ccc(Cl)c(Cl)c2)c2ccccc21"),
    ("Haloperidol", "cns_piperidine", "O=C(CCCN1CCC(O)(c2ccc(Cl)cc2)CC1)c1ccc(F)cc1", "O=C(CCC[NH+]1CCC(O)(c2ccc(Cl)cc2)CC1)c1ccc(F)cc1"),
    ("Venlafaxine", "cns_tertiary_amine", "COc1ccc(C(CN(C)C)C2(O)CCCCC2)cc1", "COc1ccc(C(C[NH+](C)C)C2(O)CCCCC2)cc1"),
    ("Propranolol", "beta_blocker", "CC(C)NCC(O)COc1cccc2ccccc12", "CC(C)[NH2+]CC(O)COc1cccc2ccccc12"),
    ("Atenolol", "beta_blocker_amide", "CC(C)NCC(O)COc1ccc(CC(N)=O)cc1", "CC(C)[NH2+]CC(O)COc1ccc(CC(N)=O)cc1"),
    ("Lidocaine", "local_anesthetic", "CCN(CC)CC(=O)Nc1c(C)cccc1C", "CC[NH+](CC)CC(=O)Nc1c(C)cccc1C"),
    ("Diphenhydramine", "antihistamine", "CN(C)CCOC(c1ccccc1)c1ccccc1", "C[NH+](C)CCOC(c1ccccc1)c1ccccc1"),
    ("Amitriptyline", "tricyclic_cns", "CN(C)CCC=C1c2ccccc2CCc2ccccc21", "C[NH+](C)CCC=C1c2ccccc2CCc2ccccc21"),
    ("Chlorpromazine", "phenothiazine", "CN(C)CCCN1c2ccccc2Sc2ccc(Cl)cc21", "C[NH+](C)CCCN1c2ccccc2Sc2ccc(Cl)cc21"),
    ("Donepezil", "ache_inhibitor", "COc1cc2c(cc1OC)C(=O)C(CC1CCN(Cc3ccccc3)CC1)C2", "COc1cc2c(cc1OC)C(=O)C(CC1CC[NH+](Cc3ccccc3)CC1)C2"),
    ("Amlodipine", "ccb_primary_amine", "CCOC(=O)C1=C(COCCN)NC(C)=C(C(=O)OC)C1c1ccccc1Cl", "CCOC(=O)C1=C(COCC[NH3+])NC(C)=C(C(=O)OC)C1c1ccccc1Cl"),
    ("Oseltamivir", "neuraminidase_amine", "CCOC(=O)C1=C[C@@H](OC(CC)CC)[C@H](NC(C)=O)[C@@H](N)C1", "CCOC(=O)C1=C[C@@H](OC(CC)CC)[C@H](NC(C)=O)[C@@H]([NH3+])C1"),
    ("Sitagliptin", "dpp4_primary_amine", "N[C@@H](CC(=O)N1CCn2c(nnc2C(F)(F)F)C1)Cc1cc(F)c(F)cc1F", "[NH3+][C@@H](CC(=O)N1CCn2c(nnc2C(F)(F)F)C1)Cc1cc(F)c(F)cc1F"),

    # --- 4. Quaternary Ammoniums, Amidines & Guanidines (12) ---
    ("Tetramethylammonium", "quat_ammonium", "C[N+](C)(C)C", None),
    ("Acetylcholine", "quat_ammonium", "CC(=O)OCC[N+](C)(C)C", None),
    ("Choline", "quat_ammonium", "C[N+](C)(C)CCO", None),
    ("L_Carnitine", "quat_zwitterion", "C[N+](C)(C)C[C@H](O)CC(=O)O", "C[N+](C)(C)C[C@H](O)CC(=O)[O-]"),
    ("Benzamidine", "amidine", "NC(=N)c1ccccc1", "NC(=[NH2+])c1ccccc1"),
    ("Guanidine", "guanidine", "NC(=N)N", "NC(=[NH2+])N"),
    ("Methylguanidine", "guanidine", "CNC(=N)N", "CNC(=[NH2+])N"),
    ("L_Arginine", "amino_acid_guanidine", "NC(=N)NCCC[C@H](N)C(=O)O", "NC(=[NH2+])NCCC[C@H]([NH3+])C(=O)[O-]"),
    ("Pentamidine", "bis_amidine", "NC(=N)c1ccc(OCCCCCOc2ccc(C(=N)N)cc2)cc1", "NC(=[NH2+])c1ccc(OCCCCCOc2ccc(C(=[NH2+])N)cc2)cc1"),
    ("Metformin", "biguanide", "CN(C)C(=N)NC(=N)N", "CN(C)C(=[NH2+])NC(=N)N"),
    ("Cimetidine", "cyanoguanidine_imid", "CN/C(=N/C#N)NCCSCc1nc[nH]c1C", None),
    ("Dabigatran", "amidine_acid", "Cn1c(CNc2ccc(C(=N)N)cc2)nc2cc(C(=O)N(CCC(=O)O)c3ccccn3)ccc21", "Cn1c(CNc2ccc(C(=[NH2+])N)cc2)nc2cc(C(=O)N(CCC(=O)[O-])c3ccccn3)ccc21"),

    # --- 5. Anilines, Amides, Lactams, Ureas, Carbamates & Hydrazides (18) ---
    ("Aniline", "aniline", "Nc1ccccc1", None),
    ("4_Chloroaniline", "aniline", "Nc1ccc(Cl)cc1", None),
    ("Diphenylamine", "diarylamine", "c1ccc(Nc2ccccc2)cc1", None),
    ("N_Methylacetamide", "secondary_amide", "CNC(C)=O", None),
    ("N_N_Dimethylacetamide", "tertiary_amide", "CN(C)C(C)=O", None),
    ("Acetaminophen", "amide_phenol", "CC(=O)Nc1ccc(O)cc1", None),
    ("Carbamazepine", "urea_tricyclic", "NC(=O)N1c2ccccc2C=Cc2ccccc21", None),
    ("Phenytoin", "hydantoin", "O=C1NC(=O)C(c2ccccc2)(c2ccccc2)N1", None),
    ("Phenobarbital", "barbiturate", "CCC1(c2ccccc2)C(=O)NC(=O)NC1=O", None),
    ("Diazepam", "benzodiazepine", "CN1C(=O)CN=C(c2ccccc2)c2cc(Cl)ccc21", None),
    ("Apixaban", "lactam_amide", "COc1ccc(-n2nc(C(N)=O)c3c2C(=O)N(c2ccc(N4CCCCC4=O)cc2)CC3)cc1", None),
    ("Rivaroxaban", "oxazolidinone_thiophene", "O=C(NC[C@H]1CN(c2ccc(N3CCOCC3=O)cc2)C(=O)O1)c1ccc(Cl)s1", None),
    ("Linezolid", "oxazolidinone_morph", "CC(=O)NC[C@H]1CN(c2ccc(N3CCOCC3)c(F)c2)C(=O)O1", None),
    ("Isoniazid", "hydrazide", "NNC(=O)c1ccncc1", None),
    ("Pyrazinamide", "pyrazine_amide", "NC(=O)c1cnccn1", None),
    ("Trimethoprim", "diaminopyrimidine", "COc1cc(Cc2cnc(N)nc2N)cc(OC)c1OC", None),
    ("Pyrimethamine", "diaminopyrimidine", "CCc1nc(N)nc(N)c1-c1ccc(Cl)cc1", None),
    ("Vorinostat", "hydroxamic_acid", "O=C(CCCCCCC(=O)Nc1ccccc1)NO", None),

    # --- 6. Sulfur & Phosphorus Chemistry (Sulfonamides, Sulfones, Sulfoxides, Sulfonates, Thiols, Phosphates) (20) ---
    ("Benzenesulfonamide", "sulfonamide", "NS(=O)(=O)c1ccccc1", None),
    ("Sulfamethoxazole", "sulfonamide_isoxazole", "Cc1cc(NS(=O)(=O)c2ccc(N)cc2)no1", None),
    ("Acetazolamide", "sulfonamide_thiadiazole", "CC(=O)Nc1nnc(S(N)(=O)=O)s1", None),
    ("Celecoxib", "sulfonamide_pyrazole", "Cc1ccc(-c2cc(C(F)(F)F)nn2-c2ccc(S(N)(=O)=O)cc2)cc1", None),
    ("Sildenafil", "sulfonamide_piperazine", "CCCc1nn(C)c2c(=O)[nH]c(-c3cc(S(=O)(=O)N4CCN(C)CC4)ccc3OCC)nc12", "CCCc1nn(C)c2c(=O)[nH]c(-c3cc(S(=O)(=O)N4CC[NH+](C)CC4)ccc3OCC)nc12"),
    ("Hydrochlorothiazide", "sulfonamide_thiazide", "NS(=O)(=O)c1cc2c(cc1Cl)NCNS2(=O)=O", None),
    ("Dapsone", "sulfone_aniline", "Nc1ccc(S(=O)(=O)c2ccc(N)cc2)cc1", None),
    ("MethylPhenylSulfone", "sulfone", "CS(=O)(=O)c1ccccc1", None),
    ("DMSO", "sulfoxide", "CS(C)=O", None),
    ("Omeprazole", "sulfoxide_benzimid", "COc1ccc2[nH]c(S(=O)Cc3ncc(C)c(OC)c3C)nc2c1", None),
    ("MethanesulfonicAcid", "sulfonic_acid", "CS(=O)(=O)O", "CS(=O)(=O)[O-]"),
    ("Taurine", "aminosulfonate", "NCCS(=O)(=O)O", "[NH3+]CCS(=O)(=O)[O-]"),
    ("Ethanethiol", "thiol", "CCS", None),
    ("Thioanisole", "thioether", "CSc1ccccc1", None),
    ("Clopidogrel", "thiophene_ester", "COC(=O)[C@H](c1ccccc1Cl)N1CCc2sccc2C1", "COC(=O)[C@H](c1ccccc1Cl)[NH+]1CCc2sccc2C1"),
    ("Olanzapine", "thienobenzodiazepine", "Cc1cc2c(s1)Nc1ccccc1N=C2N1CCN(C)CC1", "Cc1cc2c(s1)Nc1ccccc1N=C2N1CC[NH+](C)CC1"),
    ("Pioglitazone", "thiazolidinedione", "CCc1ccc(CCOc2ccc(CC3SC(=O)NC3=O)cc2)nc1", None),
    ("MethylPhosphate", "phosphate_monoester", "COP(=O)(O)O", "COP(=O)([O-])[O-]"),
    ("DimethylPhosphate", "phosphate_diester", "COP(=O)(O)OC", "COP(=O)([O-])OC"),
    ("Fosfomycin", "phosphonate_epoxide", "C[C@@H]1O[C@@H]1P(=O)(O)O", "C[C@@H]1O[C@@H]1P(=O)([O-])[O-]"),

    # --- 7. Aromatic 5- & 6-Membered Heterocycles & Nucleobases (20) ---
    ("Pyridine", "arom_6n", "c1ccncc1", None),
    ("Pyrimidine", "arom_6n", "c1cncnc1", None),
    ("Pyrazine", "arom_6n", "c1cnccn1", None),
    ("Quinoline", "arom_6n", "c1ccc2ncccc2c1", None),
    ("Pyrrole", "arom_5nh", "c1cc[nH]c1", None),
    ("Indole", "arom_5nh", "c1ccc2[nH]ccc2c1", None),
    ("Imidazole", "arom_5n_nh", "c1c[nH]cn1", None),
    ("Benzimidazole", "arom_5n_nh", "c1ccc2[nH]cnc2c1", None),
    ("Oxazole", "arom_5no", "c1cocn1", None),
    ("Isoxazole", "arom_5no", "c1ccon1", None),
    ("Thiazole", "arom_5ns", "c1cscn1", None),
    ("Pyrazole", "arom_5nn", "c1cn[nH]c1", None),
    ("Furan", "arom_5o", "c1ccoc1", None),
    ("Thiophene", "arom_5s", "c1ccsc1", None),
    ("Caffeine", "xanthine", "Cn1c(=O)c2c(ncn2C)n(C)c1=O", None),
    ("Acyclovir", "guanine_analog", "Nc1nc2c(ncn2COCCO)c(=O)[nH]1", None),
    ("Fluconazole", "triazole_antifungal", "OC(Cn1cncn1)(Cn1cncn1)c1ccc(F)cc1F", None),
    ("Risperidone", "benzisoxazole", "Cc1nc2n(c(=O)c1CCN1CCC(c3noc4cc(F)ccc34)CC1)CCCC2", "Cc1nc2n(c(=O)c1CC[NH+]1CCC(c3noc4cc(F)ccc34)CC1)CCCC2"),
    ("Losartan", "tetrazole_biphenyl", "CCCCc1nc(Cl)c(CO)n1Cc1ccc(-c2ccccc2-c2nnn[nH]2)cc1", None),
    ("Uracil", "nucleobase", "O=c1cc[nH]c(=O)[nH]1", None),

    # --- 8. Halogens (F, Cl, Br, I), Boron (B), Nitro, Nitriles & Oxygen Groups (18) ---
    ("Fluorobenzene", "halogen_f", "Fc1ccccc1", None),
    ("Chlorobenzene", "halogen_cl", "Clc1ccccc1", None),
    ("Bromobenzene", "halogen_br", "Brc1ccccc1", None),
    ("Iodobenzene", "halogen_i", "Ic1ccccc1", None),
    ("4_Bromophenol", "halogen_br_phenol", "Oc1ccc(Br)cc1", None),
    ("4_IodobenzoicAcid", "halogen_i_acid", "O=C(O)c1ccc(I)cc1", "O=C([O-])c1ccc(I)cc1"),
    ("PhenylboronicAcid", "boronic_acid", "OB(O)c1ccccc1", None),
    ("Crisaborole", "benzoxaborole", "N#Cc1ccc(Oc2ccc3c(c2)COB3O)cc1", None),
    ("Nitrobenzene", "nitro", "O=[N+]([O-])c1ccccc1", None),
    ("Chloramphenicol", "nitro_amide_diol", "O=C(NC(CO)C(O)c1ccc([N+](=O)[O-])cc1)C(Cl)Cl", None),
    ("Metronidazole", "nitro_imidazole", "Cc1ncc([N+](=O)[O-])n1CCO", None),
    ("Benzonitrile", "nitrile", "N#Cc1ccccc1", None),
    ("Anastrozole", "nitrile_triazole", "CC(C)(C#N)c1cc(Cn2cncn2)cc(C(C)(C)C#N)c1", None),
    ("JZ4_2Propylphenol", "phenol", "CCCc1ccccc1O", None),
    ("Warfarin", "coumarin", "CC(=O)CC(c1ccccc1)c1c(O)c2ccccc2oc1=O", None),
    ("Simvastatin", "lactone_ester", "CCC(C)(C)C(=O)O[C@H]1C[C@@H](C)C=C2C=C[C@H](C)[C@H](CC[C@@H]3C[C@@H](O)CC(=O)O3)[C@H]21", None),
    ("Empagliflozin", "c_glycoside", "OC[C@H]1O[C@@H](c2ccc(Cl)c(Cc3ccc(O[C@H]4CCOC4)cc3)c2)[C@H](O)[C@@H](O)[C@@H]1O", None),
    ("Testosterone", "steroid_ketone_ol", "C[C@]12CC[C@H]3[C@@H](CCC4=CC(=O)CC[C@@]43C)[C@@H]1CC[C@@H]2O", None),
]


def build_3d_mol(smiles: str) -> Chem.Mol:
    mol = Chem.MolFromSmiles(smiles)
    if mol is None:
        raise ValueError(f"Invalid SMILES: {smiles}")
    mol_h = Chem.AddHs(mol)
    params = AllChem.ETKDGv3()
    params.randomSeed = 42
    params.useSmallRingTorsions = True
    cid = AllChem.EmbedMolecule(mol_h, params)
    if cid < 0:
        cid = AllChem.EmbedMolecule(mol_h, randomSeed=42, useRandomCoords=True)
    if cid < 0:
        raise RuntimeError(f"3D embedding failed for {smiles}")
    try:
        AllChem.MMFFOptimizeMolecule(mol_h, maxIters=200)
    except Exception:
        try:
            AllChem.UFFOptimizeMolecule(mol_h, maxIters=200)
        except Exception:
            pass
    return mol_h


def run_meeko_on_mol(mol_h: Chem.Mol) -> dict[str, Any]:
    """Runs official Meeko MoleculePreparation (standard rigid-ring Vina mode) and extracts exact
    per-heavy-atom AD4 types, united-atom charges, polar HD counts/charges, and TORSDOF."""
    prep = MoleculePreparation(rigid_macrocycles=True)
    mol_setups = prep.prepare(mol_h)
    setup = mol_setups[0]
    pdbqt_str, is_ok, err = PDBQTWriterLegacy.write_string(setup)
    if not is_ok:
        raise RuntimeError(f"Meeko PDBQT write failed: {err}")

    # Parse PDBQT ATOM/HETATM lines & TORSDOF directly from Meeko's actual serialized output!
    pdbqt_atoms: list[tuple[float, float, float, float, str]] = []
    torsdof = 0
    for line in pdbqt_str.splitlines():
        if line.startswith(("ATOM  ", "HETATM")):
            x = float(line[30:38])
            y = float(line[38:46])
            z = float(line[46:54])
            tokens = line.split()
            ad_type = tokens[-1]
            q = float(tokens[-2])
            pdbqt_atoms.append((x, y, z, q, ad_type))
        elif line.startswith("TORSDOF"):
            torsdof = int(line.split()[1])

    conf = mol_h.GetConformer()
    heavy_rdkit_indices = [a.GetIdx() for a in mol_h.GetAtoms() if a.GetAtomicNum() > 1]
    idx_to_heavy_pos = {ridx: pos for pos, ridx in enumerate(heavy_rdkit_indices)}

    n_heavy = len(heavy_rdkit_indices)
    heavy_coords = []
    heavy_elems = []
    for ridx in heavy_rdkit_indices:
        p = conf.GetAtomPosition(ridx)
        heavy_coords.append((p.x, p.y, p.z))
        heavy_elems.append(mol_h.GetAtomWithIdx(ridx).GetSymbol().upper())

    # Match each PDBQT line back to heavy atom (exact <0.02 A) or parent heavy atom for HD (<1.35 A)
    ad4_types = [""] * n_heavy
    heavy_charges = [0.0] * n_heavy
    polar_h_counts = [0] * n_heavy
    polar_h_charge_sums = [0.0] * n_heavy
    unmatched_heavy = 0

    for x, y, z, q, ad_type in pdbqt_atoms:
        if ad_type in ("HD", "H"):
            best_i = -1
            best_d2 = 1.40 * 1.40
            for i, (hx, hy, hz) in enumerate(heavy_coords):
                d2 = (x - hx) ** 2 + (y - hy) ** 2 + (z - hz) ** 2
                if d2 < best_d2:
                    best_d2 = d2
                    best_i = i
            if best_i >= 0 and ad_type == "HD":
                polar_h_counts[best_i] += 1
                polar_h_charge_sums[best_i] += q
        else:
            best_i = -1
            best_d2 = 0.05 * 0.05
            for i, (hx, hy, hz) in enumerate(heavy_coords):
                if ad4_types[i] != "":
                    continue
                d2 = (x - hx) ** 2 + (y - hy) ** 2 + (z - hz) ** 2
                if d2 < best_d2:
                    best_d2 = d2
                    best_i = i
            if best_i >= 0:
                ad4_types[best_i] = ad_type
                heavy_charges[best_i] = round(q, 4)
            else:
                unmatched_heavy += 1

    if unmatched_heavy > 0 or any(t == "" for t in ad4_types):
        raise RuntimeError(f"Failed 1:1 coordinate match on {unmatched_heavy} atoms; missing={[i for i,t in enumerate(ad4_types) if not t]}")

    polar_h_avg_charges = [
        round(polar_h_charge_sums[i] / polar_h_counts[i], 4) if polar_h_counts[i] > 0 else 0.0
        for i in range(n_heavy)
    ]

    # Explicit heavy bonds + Kekule orders + explicit H coords
    mol_kek = Chem.Mol(mol_h)
    Chem.Kekulize(mol_kek, clearAromaticFlags=False)
    bonds = []
    for b in mol_kek.GetBonds():
        u = b.GetBeginAtomIdx()
        v = b.GetEndAtomIdx()
        if u in idx_to_heavy_pos and v in idx_to_heavy_pos:
            ord_val = int(round(b.GetBondTypeAsDouble()))
            bonds.append([idx_to_heavy_pos[u], idx_to_heavy_pos[v], max(1, min(3, ord_val))])

    explicit_h = []
    for a in mol_h.GetAtoms():
        if a.GetAtomicNum() == 1:
            p = conf.GetAtomPosition(a.GetIdx())
            explicit_h.append([round(p.x, 4), round(p.y, 4), round(p.z, 4)])

    net_formal = sum(a.GetFormalCharge() for a in mol_h.GetAtoms())
    net_pdbqt_q = round(sum(q for _, _, _, q, _ in pdbqt_atoms), 4)

    return {
        "heavy_atoms": [
            [heavy_elems[i], round(heavy_coords[i][0], 4), round(heavy_coords[i][1], 4), round(heavy_coords[i][2], 4)]
            for i in range(n_heavy)
        ],
        "bonds": bonds,
        "explicit_h": explicit_h,
        "meeko_ad4_types": ad4_types,
        "meeko_heavy_charges": heavy_charges,
        "meeko_polar_h_counts": polar_h_counts,
        "meeko_polar_h_charges": polar_h_avg_charges,
        "meeko_torsdof": torsdof,
        "net_formal_charge": net_formal,
        "meeko_net_charge": net_pdbqt_q,
    }


def main() -> None:
    assert len(LIGAND_PANEL) == 150, f"Expected 150 ligands, got {len(LIGAND_PANEL)}"
    records = []
    total_heavy = 0
    ad4_hist: dict[str, int] = {}

    for idx, (name, category, input_smi, ph74_smi) in enumerate(LIGAND_PANEL, 1):
        mol_in = build_3d_mol(input_smi)
        ref_in = run_meeko_on_mol(mol_in)
        total_heavy += len(ref_in["heavy_atoms"])
        for t in ref_in["meeko_ad4_types"]:
            ad4_hist[t] = ad4_hist.get(t, 0) + 1

        rec: dict[str, Any] = {
            "name": name,
            "category": category,
            "input_smiles": input_smi,
            "ph74_smiles": ph74_smi or input_smi,
            "is_ionizable_ph74": ph74_smi is not None,
            **ref_in,
        }

        if ph74_smi is not None:
            mol_p74 = build_3d_mol(ph74_smi)
            ref_p74 = run_meeko_on_mol(mol_p74)
            # Align pH 7.4 heavy-atom list onto same order (SMILES written in identical heavy atom order!)
            assert len(ref_p74["heavy_atoms"]) == len(ref_in["heavy_atoms"]), (
                f"{name}: heavy count mismatch between input and pH74 SMILES"
            )
            assert [a[0] for a in ref_p74["heavy_atoms"]] == [a[0] for a in ref_in["heavy_atoms"]], (
                f"{name}: heavy element order mismatch between input and pH74 SMILES"
            )
            rec["ph74_net_formal_charge"] = ref_p74["net_formal_charge"]
            rec["ph74_meeko_ad4_types"] = ref_p74["meeko_ad4_types"]
            rec["ph74_meeko_polar_h_counts"] = ref_p74["meeko_polar_h_counts"]
            rec["ph74_meeko_heavy_charges"] = ref_p74["meeko_heavy_charges"]
            rec["ph74_meeko_polar_h_charges"] = ref_p74["meeko_polar_h_charges"]
        else:
            rec["ph74_net_formal_charge"] = ref_in["net_formal_charge"]
            rec["ph74_meeko_ad4_types"] = ref_in["meeko_ad4_types"]
            rec["ph74_meeko_polar_h_counts"] = ref_in["meeko_polar_h_counts"]
            rec["ph74_meeko_heavy_charges"] = ref_in["meeko_heavy_charges"]
            rec["ph74_meeko_polar_h_charges"] = ref_in["meeko_polar_h_charges"]

        records.append(rec)
        if idx % 30 == 0:
            print(f"Processed {idx}/150 ({name})...")

    out_dir = Path("fixtures/validation")
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / "meeko_ad4_pdbqt_gold.json"
    payload = {
        "schema": "kite-meeko-parity-v1",
        "rdkit_version": rdkit.__version__,
        "meeko_version": meeko.__version__,
        "ligand_count": len(records),
        "total_heavy_atoms": total_heavy,
        "ad4_type_histogram": dict(sorted(ad4_hist.items())),
        "ligands": records,
    }
    out_path.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    print(
        f"Wrote {out_path} ({out_path.stat().st_size / 1024:.1f} KB): "
        f"{len(records)} ligands, {total_heavy} heavy atoms, "
        f"RDKit {rdkit.__version__}, Meeko {meeko.__version__}"
    )
    print("AD4 histogram:", dict(sorted(ad4_hist.items())))


if __name__ == "__main__":
    main()
