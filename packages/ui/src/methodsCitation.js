// SPDX-License-Identifier: Apache-2.0
// Publication-ready Materials & Methods + Full References Writer from real KITE Studio sessions.

export const CitationStyle = Object.freeze({
  Numbered: 'numbered',
  AuthorYear: 'author_year',
  Latex: 'latex',
});

/**
 * Curated, peer-reviewed bibliographic reference catalog covering KITE Studio and every
 * upstream database, docking engine, scoring function, analysis algorithm, and render backend.
 */
export const REFERENCE_CATALOG = Object.freeze({
  kite_studio_preprint: Object.freeze({
    id: 'kite_studio_preprint',
    bibtexKey: 'duzgun_kite_studio_2026',
    entryType: 'article',
    risType: 'JOUR',
    authorList: ['Düzgün, Zekeriya'],
    authors: 'Düzgün, Z.',
    shortAuthor: 'Düzgün',
    year: 2026,
    title:
      'KITE Studio 1.0 for molecular docking and analysis of protein-ligand structures and trajectories',
    journal: 'ChemRxiv',
    volume: '',
    issue: '',
    pages: '',
    note: 'Preprint',
    doi: '10.26434/chemrxiv.15015297/v1',
    url: 'https://doi.org/10.26434/chemrxiv.15015297/v1',
  }),
  kite_studio: Object.freeze({
    id: 'kite_studio',
    bibtexKey: 'duzgun2026kitestudio',
    entryType: 'software',
    risType: 'COMP',
    authorList: ['Düzgün, Zekeriya'],
    authors: 'Düzgün, Z.',
    shortAuthor: 'Düzgün',
    year: 2026,
    title:
      'KITE Studio: An Apache-2.0 Cross-Platform Workbench for Molecular Docking, Structural and Molecular Dynamics Analysis, and Publication Rendering',
    journal: 'Zenodo',
    volume: '',
    issue: '',
    pages: '',
    doi: '10.5281/zenodo.25691064',
    url: 'https://github.com/zduzgun/KITE-STUDIO',
  }),
  rcsb_pdb: Object.freeze({
    id: 'rcsb_pdb',
    bibtexKey: 'berman2000pdb',
    entryType: 'article',
    risType: 'JOUR',
    authorList: [
      'Berman, Helen M.',
      'Westbrook, John',
      'Feng, Zukang',
      'Gilliland, Gary',
      'Bhat, T. N.',
      'Weissig, Helge',
      'Shindyalov, Ilya N.',
      'Bourne, Philip E.',
    ],
    authors:
      'Berman, H. M., Westbrook, J., Feng, Z., Gilliland, G., Bhat, T. N., Weissig, H., Shindyalov, I. N., & Bourne, P. E.',
    shortAuthor: 'Berman et al.',
    year: 2000,
    title: 'The Protein Data Bank',
    journal: 'Nucleic Acids Research',
    volume: '28',
    issue: '1',
    pages: '235-242',
    doi: '10.1093/nar/28.1.235',
  }),
  alphafold2: Object.freeze({
    id: 'alphafold2',
    bibtexKey: 'jumper2021alphafold',
    entryType: 'article',
    risType: 'JOUR',
    authorList: [
      'Jumper, John',
      'Evans, Richard',
      'Pritzel, Alexander',
      'Green, Tim',
      'Figurnov, Michael',
      'Ronneberger, Olaf',
      'Tunyasuvunakool, Kathryn',
      'Bates, Russ',
      'Žídek, Augustin',
      'Potapenko, Anna',
      'Hassabis, Demis',
    ],
    authors:
      'Jumper, J., Evans, R., Pritzel, A., Green, T., Figurnov, M., Ronneberger, O., Tunyasuvunakool, K., Bates, R., Žídek, A., Potapenko, A., et al.',
    shortAuthor: 'Jumper et al.',
    year: 2021,
    title: 'Highly accurate protein structure prediction with AlphaFold',
    journal: 'Nature',
    volume: '596',
    issue: '7873',
    pages: '583-589',
    doi: '10.1038/s41586-021-03819-2',
  }),
  alphafold_db: Object.freeze({
    id: 'alphafold_db',
    bibtexKey: 'varadi2024alphafolddb',
    entryType: 'article',
    risType: 'JOUR',
    authorList: [
      'Varadi, Mihaly',
      'Bertoni, Damian',
      'Magana, Paulyna',
      'Paramval, Urmila',
      'Pidruchna, Ivanna',
      'Radhakrishnan, Malarvizhi',
      'Tsenkov, Maxim',
      'Nair, Sreenath',
      'Mirdita, Milot',
      'Velankar, Sameer',
    ],
    authors:
      'Varadi, M., Bertoni, D., Magana, P., Paramval, U., Pidruchna, I., Radhakrishnan, M., Tsenkov, M., Nair, S., Mirdita, M., Yeo, J., et al.',
    shortAuthor: 'Varadi et al.',
    year: 2024,
    title:
      'AlphaFold Protein Structure Database in 2024: providing structure coverage for over 214 million protein sequences',
    journal: 'Nucleic Acids Research',
    volume: '52',
    issue: 'D1',
    pages: 'D368-D375',
    doi: '10.1093/nar/gkad1011',
  }),
  pubchem: Object.freeze({
    id: 'pubchem',
    bibtexKey: 'kim2023pubchem',
    entryType: 'article',
    risType: 'JOUR',
    authorList: [
      'Kim, Sunghwan',
      'Chen, Jie',
      'Cheng, Tiejun',
      'Gindulyte, Asta',
      'He, Jia',
      'He, Siqian',
      'Li, Qingliang',
      'Shoemaker, Benjamin A.',
      'Thiessen, Paul A.',
      'Yu, Bo',
      'Zaslavsky, Leonid',
      'Zhang, Jian',
      'Bolton, Evan E.',
    ],
    authors:
      'Kim, S., Chen, J., Cheng, T., Gindulyte, A., He, J., He, S., Li, Q., Shoemaker, B. A., Thiessen, P. A., Yu, B., Zaslavsky, L., Zhang, J., & Bolton, E. E.',
    shortAuthor: 'Kim et al.',
    year: 2023,
    title: 'PubChem 2023 update',
    journal: 'Nucleic Acids Research',
    volume: '51',
    issue: 'D1',
    pages: 'D1373-D1380',
    doi: '10.1093/nar/gkac956',
  }),
  chembl: Object.freeze({
    id: 'chembl',
    bibtexKey: 'zdrazil2024chembl',
    entryType: 'article',
    risType: 'JOUR',
    authorList: [
      'Zdrazil, Barbara',
      'Felix, Eloy',
      'Hunter, Fiona',
      'Manners, Emma J.',
      'Blackshaw, James',
      'Corbett, Sybilla',
      'de Veij, Marleen',
      'Ioannidis, Harris',
      'Lopez, David Mendez',
      'Leach, Andrew R.',
    ],
    authors:
      'Zdrazil, B., Felix, E., Hunter, F., Manners, E. J., Blackshaw, J., Corbett, S., de Veij, M., Ioannidis, H., Lopez, D. M., Mosquera, J. F., et al.',
    shortAuthor: 'Zdrazil et al.',
    year: 2024,
    title:
      'The ChEMBL Database in 2023: a drug discovery platform spanning multiple bioactivity data types and time periods',
    journal: 'Nucleic Acids Research',
    volume: '52',
    issue: 'D1',
    pages: 'D1180-D1192',
    doi: '10.1093/nar/gkad1004',
  }),
  vina2010: Object.freeze({
    id: 'vina2010',
    bibtexKey: 'trott2010vina',
    entryType: 'article',
    risType: 'JOUR',
    authorList: ['Trott, Oleg', 'Olson, Arthur J.'],
    authors: 'Trott, O., & Olson, A. J.',
    shortAuthor: 'Trott & Olson',
    year: 2010,
    title:
      'AutoDock Vina: improving the speed and accuracy of docking with a new scoring function, efficient optimization, and multithreading',
    journal: 'Journal of Computational Chemistry',
    volume: '31',
    issue: '2',
    pages: '455-461',
    doi: '10.1002/jcc.21334',
  }),
  gasteiger1980: Object.freeze({
    id: 'gasteiger1980',
    bibtexKey: 'gasteiger1980peoe',
    entryType: 'article',
    risType: 'JOUR',
    authorList: ['Gasteiger, Johann', 'Marsili, Mario'],
    authors: 'Gasteiger, J., & Marsili, M.',
    shortAuthor: 'Gasteiger & Marsili',
    year: 1980,
    title:
      'Iterative partial equalization of orbital electronegativity—a rapid access to atomic charges',
    journal: 'Tetrahedron',
    volume: '36',
    issue: '22',
    pages: '3219-3228',
    doi: '10.1016/0040-4020(80)80168-2',
  }),
  posebusters2024: Object.freeze({
    id: 'posebusters2024',
    bibtexKey: 'buttenschoen2024posebusters',
    entryType: 'article',
    risType: 'JOUR',
    authorList: ['Buttenschoen, Martin', 'Morris, Garrett M.', 'Deane, Charlotte M.'],
    authors: 'Buttenschoen, M., Morris, G. M., & Deane, C. M.',
    shortAuthor: 'Buttenschoen et al.',
    year: 2024,
    title:
      'PoseBusters: AI-based docking methods fail to generate physically valid poses or generalise to novel sequences',
    journal: 'Chemical Science',
    volume: '15',
    issue: '9',
    pages: '3130-3139',
    doi: '10.1039/D3SC04185A',
  }),
  vina2021: Object.freeze({
    id: 'vina2021',
    bibtexKey: 'eberhardt2021vina',
    entryType: 'article',
    risType: 'JOUR',
    authorList: [
      'Eberhardt, Jerome',
      'Santos-Martins, Diogo',
      'Tillack, Andreas F.',
      'Forli, Stefano',
    ],
    authors: 'Eberhardt, J., Santos-Martins, D., Tillack, A. F., & Forli, S.',
    shortAuthor: 'Eberhardt et al.',
    year: 2021,
    title: 'AutoDock Vina 1.2.0: New Docking Methods, Expanded Force Field, and Python Bindings',
    journal: 'Journal of Chemical Information and Modeling',
    volume: '61',
    issue: '8',
    pages: '3891-3898',
    doi: '10.1021/acs.jcim.1c00203',
  }),
  vinardo: Object.freeze({
    id: 'vinardo',
    bibtexKey: 'quiroga2016vinardo',
    entryType: 'article',
    risType: 'JOUR',
    authorList: ['Quiroga, Rodrigo', 'Villarreal, Marcos A.'],
    authors: 'Quiroga, R., & Villarreal, M. A.',
    shortAuthor: 'Quiroga & Villarreal',
    year: 2016,
    title:
      'Vinardo: A Scoring Function Based on Autodock Vina Improves Scoring, Docking, and Virtual Screening',
    journal: 'PLoS ONE',
    volume: '11',
    issue: '5',
    pages: 'e0155183',
    doi: '10.1371/journal.pone.0155183',
  }),
  qvina2: Object.freeze({
    id: 'qvina2',
    bibtexKey: 'alhossary2015qvina2',
    entryType: 'article',
    risType: 'JOUR',
    authorList: [
      'Alhossary, Amr',
      'Handoko, Stephanus Daniel',
      'Mu, Yuguang',
      'Kwoh, Chee-Keong',
    ],
    authors: 'Alhossary, A., Handoko, S. D., Mu, Y., & Kwoh, C.-K.',
    shortAuthor: 'Alhossary et al.',
    year: 2015,
    title: 'Fast, accurate, and reliable molecular docking with QuickVina 2',
    journal: 'Bioinformatics',
    volume: '31',
    issue: '13',
    pages: '2214-2216',
    doi: '10.1093/bioinformatics/btv082',
  }),
  qvina_w: Object.freeze({
    id: 'qvina_w',
    bibtexKey: 'hassan2017qvinaw',
    entryType: 'article',
    risType: 'JOUR',
    authorList: [
      'Hassan, Nafisa M.',
      'Alhossary, Amr A.',
      'Mu, Yuguang',
      'Kwoh, Chee-Keong',
    ],
    authors: 'Hassan, N. M., Alhossary, A. A., Mu, Y., & Kwoh, C.-K.',
    shortAuthor: 'Hassan et al.',
    year: 2017,
    title:
      'Protein-Ligand Blind Docking Using QuickVina-W With Inter-Process Spatio-Temporal Integration',
    journal: 'Scientific Reports',
    volume: '7',
    issue: '1',
    pages: '15451',
    doi: '10.1038/s41598-017-15571-7',
  }),
  smina: Object.freeze({
    id: 'smina',
    bibtexKey: 'koes2013smina',
    entryType: 'article',
    risType: 'JOUR',
    authorList: ['Koes, David Ryan', 'Baumgartner, Matthew P.', 'Camacho, Carlos J.'],
    authors: 'Koes, D. R., Baumgartner, M. P., & Camacho, C. J.',
    shortAuthor: 'Koes et al.',
    year: 2013,
    title:
      'Lessons Learned in Empirical Scoring with smina from the CSAR 2011 Benchmarking Exercise',
    journal: 'Journal of Chemical Information and Modeling',
    volume: '53',
    issue: '8',
    pages: '1893-1904',
    doi: '10.1021/ci300604z',
  }),
  gnina: Object.freeze({
    id: 'gnina',
    bibtexKey: 'mcnutt2021gnina',
    entryType: 'article',
    risType: 'JOUR',
    authorList: [
      'McNutt, Andrew T.',
      'Francoeur, Paul',
      'Aggarwal, Rishal',
      'Masuda, Tomohide',
      'Meli, Rocco',
      'Ragoza, Matthew',
      'Sunseri, Jocelyn',
      'Koes, David Ryan',
    ],
    authors:
      'McNutt, A. T., Francoeur, P., Aggarwal, R., Masuda, T., Meli, R., Ragoza, M., Sunseri, J., & Koes, D. R.',
    shortAuthor: 'McNutt et al.',
    year: 2021,
    title: 'GNINA 1.0: molecular docking with deep learning',
    journal: 'Journal of Cheminformatics',
    volume: '13',
    issue: '1',
    pages: '43',
    doi: '10.1186/s13321-021-00522-2',
  }),
  chemplp: Object.freeze({
    id: 'chemplp',
    bibtexKey: 'korb2009plants',
    entryType: 'article',
    risType: 'JOUR',
    authorList: ['Korb, Oliver', 'Stützle, Thomas', 'Exner, Thomas E.'],
    authors: 'Korb, O., Stützle, T., & Exner, T. E.',
    shortAuthor: 'Korb et al.',
    year: 2009,
    title: 'Empirical Scoring Functions for Advanced Protein-Ligand Docking with PLANTS',
    journal: 'Journal of Chemical Information and Modeling',
    volume: '49',
    issue: '1',
    pages: '84-96',
    doi: '10.1021/ci800298z',
  }),
  autodock_gpu: Object.freeze({
    id: 'autodock_gpu',
    bibtexKey: 'santosmartins2021autodockgpu',
    entryType: 'article',
    risType: 'JOUR',
    authorList: [
      'Santos-Martins, Diogo',
      'Solis-Vasquez, Leonardo',
      'Tillack, Andreas F.',
      'Sanner, Michel F.',
      'Koch, Andreas',
      'Forli, Stefano',
    ],
    authors:
      'Santos-Martins, D., Solis-Vasquez, L., Tillack, A. F., Sanner, M. F., Koch, A., & Forli, S.',
    shortAuthor: 'Santos-Martins et al.',
    year: 2021,
    title: 'Accelerating AutoDock4 with GPUs and Gradient-Based Local Search',
    journal: 'Journal of Chemical Theory and Computation',
    volume: '17',
    issue: '2',
    pages: '1060-1073',
    doi: '10.1021/acs.jctc.0c01006',
  }),
  boltz2: Object.freeze({
    id: 'boltz2',
    bibtexKey: 'passaro2025boltz2',
    entryType: 'article',
    risType: 'JOUR',
    authorList: [
      'Passaro, Saro',
      'Corso, Gabriele',
      'Wohlwend, Jeremy',
      'Reveiz, Mateo',
      'Thaler, Stephan',
      'Somnath, Vignesh Ram',
      'Getz, Noah',
      'Portnoi, Tally',
      'Roy, Julien',
      'Stark, Hannes',
    ],
    authors:
      'Passaro, S., Corso, G., Wohlwend, J., Reveiz, M., Thaler, S., Somnath, V. R., Getz, N., Portnoi, T., Roy, J., Stark, H., et al.',
    shortAuthor: 'Passaro et al.',
    year: 2025,
    title: 'Boltz-2: Towards Accurate and Efficient Binding Affinity Prediction',
    journal: 'bioRxiv',
    volume: '',
    issue: '',
    pages: '',
    doi: '10.1101/2025.06.14.659707',
  }),
  molstar: Object.freeze({
    id: 'molstar',
    bibtexKey: 'sehnal2021molstar',
    entryType: 'article',
    risType: 'JOUR',
    authorList: [
      'Sehnal, David',
      'Bittrich, Sebastian',
      'Deshpande, Mandar',
      'Svobodová, Radka',
      'Berka, Karel',
      'Bazgier, Václav',
      'Velankar, Sameer',
      'Burley, Stephen K.',
      'Koča, Jaroslav',
      'Rose, Alexander S.',
    ],
    authors:
      'Sehnal, D., Bittrich, S., Deshpande, M., Svobodová, R., Berka, K., Bazgier, V., Velankar, S., Burley, S. K., Koča, J., & Rose, A. S.',
    shortAuthor: 'Sehnal et al.',
    year: 2021,
    title: 'Mol* Viewer: modern web app for 3D visualization and analysis of large biomolecular structures',
    journal: 'Nucleic Acids Research',
    volume: '49',
    issue: 'W1',
    pages: 'W431-W437',
    doi: '10.1093/nar/gkab314',
  }),
  plip: Object.freeze({
    id: 'plip',
    bibtexKey: 'adasme2021plip',
    entryType: 'article',
    risType: 'JOUR',
    authorList: [
      'Adasme, Melissa F.',
      'Linnemann, Katja L.',
      'Bolz, Sarah Naomi',
      'Kaiser, Florian',
      'Salentin, Sebastian',
      'Haupt, V. Joachim',
      'Schroeder, Michael',
    ],
    authors:
      'Adasme, M. F., Linnemann, K. L., Bolz, S. N., Kaiser, F., Salentin, S., Haupt, V. J., & Schroeder, M.',
    shortAuthor: 'Adasme et al.',
    year: 2021,
    title: 'PLIP 2021: expanding the scope of the protein-ligand interaction profiler to DNA and RNA',
    journal: 'Nucleic Acids Research',
    volume: '49',
    issue: 'W1',
    pages: 'W530-W534',
    doi: '10.1093/nar/gkab294',
  }),
  freesasa: Object.freeze({
    id: 'freesasa',
    bibtexKey: 'mitternacht2016freesasa',
    entryType: 'article',
    risType: 'JOUR',
    authorList: ['Mitternacht, Simon'],
    authors: 'Mitternacht, S.',
    shortAuthor: 'Mitternacht',
    year: 2016,
    title: 'FreeSASA: An open source C library for solvent accessible surface area calculations',
    journal: 'F1000Research',
    volume: '5',
    issue: '',
    pages: '189',
    doi: '10.12688/f1000research.7931.1',
  }),
  kabsch: Object.freeze({
    id: 'kabsch',
    bibtexKey: 'kabsch1976rotation',
    entryType: 'article',
    risType: 'JOUR',
    authorList: ['Kabsch, Wolfgang'],
    authors: 'Kabsch, W.',
    shortAuthor: 'Kabsch',
    year: 1976,
    title: 'A solution for the best rotation to relate two sets of vectors',
    journal: 'Acta Crystallographica Section A',
    volume: '32',
    issue: '5',
    pages: '922-923',
    doi: '10.1107/S0567739476001873',
  }),
  blosum62: Object.freeze({
    id: 'blosum62',
    bibtexKey: 'henikoff1992blosum62',
    entryType: 'article',
    risType: 'JOUR',
    authorList: ['Henikoff, Steven', 'Henikoff, Jorja G.'],
    authors: 'Henikoff, S., & Henikoff, J. G.',
    shortAuthor: 'Henikoff & Henikoff',
    year: 1992,
    title: 'Amino acid substitution matrices from protein blocks',
    journal: 'Proceedings of the National Academy of Sciences',
    volume: '89',
    issue: '22',
    pages: '10915-10919',
    doi: '10.1073/pnas.89.22.10915',
  }),
  dssp: Object.freeze({
    id: 'dssp',
    bibtexKey: 'kabsch1983dssp',
    entryType: 'article',
    risType: 'JOUR',
    authorList: ['Kabsch, Wolfgang', 'Sander, Christian'],
    authors: 'Kabsch, W., & Sander, C.',
    shortAuthor: 'Kabsch & Sander',
    year: 1983,
    title:
      'Dictionary of protein secondary structure: Pattern recognition of hydrogen-bonded and geometrical features',
    journal: 'Biopolymers',
    volume: '22',
    issue: '12',
    pages: '2577-2637',
    doi: '10.1002/bip.360221211',
  }),
  gromacs: Object.freeze({
    id: 'gromacs',
    bibtexKey: 'abraham2015gromacs',
    entryType: 'article',
    risType: 'JOUR',
    authorList: [
      'Abraham, Mark James',
      'Murtola, Teemu',
      'Schulz, Roland',
      'Páll, Szilárd',
      'Smith, Jeremy C.',
      'Hess, Berk',
      'Lindahl, Erik',
    ],
    authors:
      'Abraham, M. J., Murtola, T., Schulz, R., Páll, S., Smith, J. C., Hess, B., & Lindahl, E.',
    shortAuthor: 'Abraham et al.',
    year: 2015,
    title:
      'GROMACS: High performance molecular simulations through multi-level parallelism from laptops to supercomputers',
    journal: 'SoftwareX',
    volume: '1-2',
    issue: '',
    pages: '19-25',
    doi: '10.1016/j.softx.2015.06.001',
  }),
  oidn: Object.freeze({
    id: 'oidn',
    bibtexKey: 'afra2024oidn',
    entryType: 'software',
    risType: 'COMP',
    authorList: ['Áfra, Attila T.'],
    authors: 'Áfra, A. T.',
    shortAuthor: 'Áfra',
    year: 2024,
    title: 'Intel Open Image Denoise: High-Performance Denoising Library for Ray Tracing',
    journal: 'Intel Corporation',
    volume: '',
    issue: '',
    pages: '',
    doi: '',
    url: 'https://www.openimagedenoise.org/',
  }),
});

const ENGINE_CITATIONS = {
  vina: {
    name: 'AutoDock Vina',
    cite: 'Eberhardt et al. (J. Chem. Inf. Model. 2021, 61, 3891-3898); Trott & Olson (J. Comput. Chem. 2010, 31, 455-461)',
  },
  vinardo: {
    name: 'AutoDock Vina (Vinardo scoring)',
    cite: 'Quiroga & Villarreal (PLoS ONE 2016, 11, e0155183); Eberhardt et al. (J. Chem. Inf. Model. 2021, 61, 3891-3898)',
  },
  qvina2: {
    name: 'QuickVina 2',
    cite: 'Alhossary et al. (Bioinformatics 2015, 31, 2214-2216); Trott & Olson (J. Comput. Chem. 2010, 31, 455-461)',
  },
  qvina_w: {
    name: 'QuickVina-W',
    cite: 'Hassan et al. (Sci. Rep. 2017, 7, 15451); Trott & Olson (J. Comput. Chem. 2010, 31, 455-461)',
  },
  smina: {
    name: 'smina',
    cite: 'Koes et al. (J. Chem. Inf. Model. 2013, 53, 1893-1904)',
  },
  gnina_standalone: {
    name: 'GNINA',
    cite: 'McNutt et al. (J. Cheminform. 2021, 13, 43)',
  },
  gnina_original: {
    name: 'GNINA',
    cite: 'McNutt et al. (J. Cheminform. 2021, 13, 43)',
  },
  autodock_gpu: {
    name: 'AutoDock-GPU',
    cite: 'Santos-Martins et al. (J. Chem. Theory Comput. 2021, 17, 1060-1073)',
  },
  dock: {
    name: 'KITE Apex (multi-engine search with 3-CNN ensemble rescoring)',
    cite: 'Duzgun, Z. (KITE Studio / KITE Apex, 2026); McNutt et al. (J. Cheminform. 2021, 13, 43); Alhossary et al. (Bioinformatics 2015, 31, 2214-2216)',
  },
  dock_native: {
    name: 'KITE Apex Native',
    cite: 'Duzgun, Z. (KITE Studio / KITE Apex, 2026)',
  },
};

function fmtNum(val, digits = 2) {
  const n = Number(val);
  return Number.isFinite(n) ? n.toFixed(digits) : null;
}

function normalizeEngineKey(rawEngine, scoring) {
  const s = String(rawEngine || '').trim().toLowerCase();
  const sc = String(scoring || '').trim().toLowerCase();
  if (s === 'vinardo') return 'vinardo';
  if (s === 'auto_dock_vina' || s === 'autodock_vina' || s === 'vina') {
    return sc === 'vinardo' ? 'vinardo' : 'vina';
  }
  if (s === 'quickvina2' || s === 'qvina2') return 'qvina2';
  if (s === 'quickvina_w' || s === 'qvina_w' || s === 'qvina-w') return 'qvina_w';
  if (s === 'smina') return 'smina';
  if (s === 'gnina' || s === 'gnina_standalone') return 'gnina_standalone';
  if (s === 'gnina_original') return 'gnina_original';
  if (s === 'autodock_gpu' || s === 'autodock-gpu') return 'autodock_gpu';
  if (s === 'dock_native') return 'dock_native';
  if (s === 'dock' || s === 'kite_apex' || s === 'kite_apex_plus') return 'dock';
  return 'vina';
}

function formatNumberRanges(nums) {
  const sorted = Array.from(new Set(nums)).sort((a, b) => a - b);
  if (sorted.length === 0) return '';
  const parts = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i <= sorted.length; i += 1) {
    const cur = sorted[i];
    if (cur === prev + 1) {
      prev = cur;
      continue;
    }
    if (prev - start >= 2) {
      parts.push(`${start}-${prev}`);
    } else if (prev === start + 1) {
      parts.push(`${start}, ${prev}`);
    } else {
      parts.push(`${start}`);
    }
    start = cur;
    prev = cur;
  }
  return `[${parts.join(', ')}]`;
}

export function formatReferenceEntry(ref, { appVersion = null } = {}) {
  if (!ref) return '';
  const title =
    ref.id === 'kite_studio' && appVersion
      ? `${ref.title} (v${String(appVersion).replace(/^v/i, '')})`
      : ref.title;
  const volPart = ref.volume
    ? ref.issue
      ? `, ${ref.volume}(${ref.issue})`
      : `, ${ref.volume}`
    : '';
  const pagesPart = ref.pages ? `, ${ref.pages}` : '';
  const journalPart = ref.journal ? ` ${ref.journal}${volPart}${pagesPart}.` : '';
  const doiPart = ref.doi ? ` https://doi.org/${ref.doi}` : ref.url ? ` ${ref.url}` : '';
  return `${ref.authors} (${ref.year}). ${title}.${journalPart}${doiPart}`.trim();
}

export function formatBibtexEntry(ref, { appVersion = null } = {}) {
  if (!ref) return '';
  const type = ref.entryType === 'software' ? 'software' : 'article';
  const title =
    ref.id === 'kite_studio' && appVersion
      ? `${ref.title} (v${String(appVersion).replace(/^v/i, '')})`
      : ref.title;
  const authorBib = (ref.authorList || [ref.authors]).join(' and ');
  const lines = [
    `@${type}{${ref.bibtexKey},`,
    `  author  = {${authorBib}},`,
    `  title   = {{${title}}},`,
    `  year    = {${ref.year}},`,
  ];
  if (type === 'article' && ref.journal) lines.push(`  journal = {${ref.journal}},`);
  if (type === 'software' && ref.journal) lines.push(`  publisher = {${ref.journal}},`);
  if (ref.volume) lines.push(`  volume  = {${ref.volume}},`);
  if (ref.issue) lines.push(`  number  = {${ref.issue}},`);
  if (ref.pages) lines.push(`  pages   = {${ref.pages}},`);
  if (ref.id === 'kite_studio' && appVersion) {
    lines.push(`  version = {${String(appVersion).replace(/^v/i, '')}},`);
    lines.push('  license = {Apache-2.0},');
  }
  if (ref.doi) lines.push(`  doi     = {${ref.doi}},`);
  if (ref.url) lines.push(`  url     = {${ref.url}},`);
  if (ref.note) lines.push(`  note    = {${ref.note}},`);
  lines[lines.length - 1] = lines[lines.length - 1].replace(/,$/, '');
  lines.push('}');
  return lines.join('\n');
}

export function formatRisEntry(ref, { appVersion = null } = {}) {
  if (!ref) return '';
  const title =
    ref.id === 'kite_studio' && appVersion
      ? `${ref.title} (v${String(appVersion).replace(/^v/i, '')})`
      : ref.title;
  const lines = [`TY  - ${ref.risType || 'JOUR'}`];
  for (const au of ref.authorList || [ref.authors]) {
    lines.push(`AU  - ${au}`);
  }
  lines.push(`PY  - ${ref.year}`);
  lines.push(`TI  - ${title}`);
  if (ref.journal) lines.push(`JO  - ${ref.journal}`);
  if (ref.volume) lines.push(`VL  - ${ref.volume}`);
  if (ref.issue) lines.push(`IS  - ${ref.issue}`);
  if (ref.pages) {
    const [sp, ep] = String(ref.pages).split('-');
    if (sp) lines.push(`SP  - ${sp.trim()}`);
    if (ep) lines.push(`EP  - ${ep.trim()}`);
  }
  if (ref.doi) lines.push(`DO  - ${ref.doi}`);
  if (ref.url) lines.push(`UR  - ${ref.url}`);
  lines.push('ER  - ');
  return lines.join('\n');
}

function formatPrepClauses(prepConfig, citeFn = null, dockRes = null) {
  const prepBits = [];
  if (!prepConfig || typeof prepConfig !== 'object') return prepBits;
  const isLegacyV1 = String(prepConfig.prep_protocol_version || '').trim() === 'prep-v1-heuristic';
  if (typeof prepConfig.water_retention === 'string') {
    const wMap = {
      strip_bulk: 'bulk crystallographic waters removed',
      retain_bridging: 'bridging active-site waters retained and bulk waters removed',
      retain_all: 'all crystallographic waters retained',
      retain_pocket: 'binding-pocket waters retained',
      strip_all: 'all crystallographic waters removed',
    };
    prepBits.push(wMap[prepConfig.water_retention] || `water policy: ${prepConfig.water_retention}`);
  } else if (prepConfig.keep_waters !== undefined) {
    prepBits.push(
      prepConfig.keep_waters ? 'crystallographic waters retained' : 'crystallographic waters removed'
    );
  }
  if (typeof prepConfig.metal_retention === 'string') {
    prepBits.push(
      prepConfig.metal_retention.includes('strip') || prepConfig.metal_retention.includes('remove')
        ? 'metal ions removed'
        : 'structural and catalytic metal ions preserved'
    );
  } else if (prepConfig.keep_metals !== undefined) {
    prepBits.push(
      prepConfig.keep_metals !== false ? 'structural metal ions preserved' : 'metal ions removed'
    );
  }
  if (typeof prepConfig.cofactor_retention === 'string') {
    prepBits.push(
      prepConfig.cofactor_retention.includes('strip') || prepConfig.cofactor_retention.includes('remove')
        ? 'cofactors removed'
        : prepConfig.cofactor_retention === 'retain_pocket_only'
          ? 'binding-site cofactors retained'
          : 'cofactors preserved'
    );
  } else if (prepConfig.keep_cofactors !== undefined) {
    prepBits.push(prepConfig.keep_cofactors !== false ? 'cofactors preserved' : 'cofactors removed');
  }
  const assignCharges = prepConfig?.ligand?.assign_partial_charges;
  const chargeModel = String(prepConfig?.ligand?.charge_model || '').toLowerCase();
  const usesGasteiger =
    assignCharges !== false &&
    chargeModel !== 'none' &&
    chargeModel !== 'disabled' &&
    chargeModel !== 'zero';
  const citeGasteiger = usesGasteiger
    ? typeof citeFn === 'function'
      ? citeFn('gasteiger1980')
      : ' (Gasteiger & Marsili, 1980)'
    : '';
  const chargeClause = usesGasteiger
    ? `AutoDock4 atom typing, and 6-iteration Gasteiger-Marsili PEOE partial charges${citeGasteiger}`
    : 'AutoDock4 atom typing (partial charges disabled)';
  if (isLegacyV1) {
    if (prepConfig.protonation_mode === 'physiological_ph74') {
      prepBits.push(
        'input protonation states preserved as supplied with heuristic degree-based donor/acceptor typing and 6-step electronegativity-equalization partial charges (no automated pKa/tautomer enumeration)'
      );
    } else if (prepConfig.protonation_mode === 'acidic_ph55') {
      prepBits.push(
        'heuristic acidic pH 5.5 nitrogen formal-charge adjustment (+0.35 e) with 6-step electronegativity-equalization partial charges (no automated pKa/tautomer enumeration)'
      );
    } else if (prepConfig.protonation_mode === 'basic_ph85') {
      prepBits.push(
        'heuristic basic pH 8.5 terminal-oxygen formal-charge adjustment (-0.45 e) with 6-step electronegativity-equalization partial charges (no automated pKa/tautomer enumeration)'
      );
    } else if (prepConfig.protonation_mode === 'crystal_as_is') {
      prepBits.push(
        'crystallographic/input protonation states preserved as-is with 6-step electronegativity-equalization partial charges'
      );
    }
  } else if (prepConfig.protonation_mode === 'physiological_ph74') {
    prepBits.push(
      `unified chemical-graph perception with rule-based pH 7.4 functional-group ionization (carboxylate/sulfonate/phosphate deprotonation, aliphatic amine protonation with diamine pKa2 suppression, and amidine/guanidine protonation; without full tautomer enumeration), ${chargeClause}`
    );
  } else if (prepConfig.protonation_mode === 'acidic_ph55') {
    prepBits.push(
      `unified chemical-graph perception with rule-based acidic pH 5.5 functional-group ionization (including imidazole protonation), ${chargeClause}`
    );
  } else if (prepConfig.protonation_mode === 'basic_ph85') {
    prepBits.push(
      `unified chemical-graph perception with rule-based basic pH 8.5 functional-group ionization, ${chargeClause}`
    );
  }
  const overrides = prepConfig?.ligand?.atom_charge_overrides;
  const overrideCount =
    overrides && typeof overrides === 'object' ? Object.keys(overrides).length : 0;
  if (overrideCount > 0) {
    prepBits.push(
      usesGasteiger
        ? `${overrideCount} user-specified per-atom formal-charge override${overrideCount === 1 ? '' : 's'} applied prior to Gasteiger-Marsili PEOE charge calculation`
        : `${overrideCount} user-specified per-atom formal-charge override${overrideCount === 1 ? '' : 's'} applied`
    );
  } else if (prepConfig.protonation_mode === 'crystal_as_is') {
    prepBits.push(
      `crystallographic/input protonation states preserved as-is with unified chemical-graph ${chargeClause}`
    );
  }
  if (typeof prepConfig.prep_protocol_version === 'string' && prepConfig.prep_protocol_version.trim()) {
    prepBits.push(`preparation protocol ${prepConfig.prep_protocol_version.trim()}`);
  }
  let manifestFlexResidues = [];
  if (Array.isArray(dockRes?.executed_flex_residues)) {
    manifestFlexResidues = dockRes.executed_flex_residues.filter(Boolean);
  } else {
    const rawRunJson = dockRes?.artifacts?.run_json || dockRes?.run_json;
    if (typeof rawRunJson === 'string' && rawRunJson.trim()) {
      try {
        const parsedRun = JSON.parse(rawRunJson);
        if (Array.isArray(parsedRun?.executed_flex_residues)) {
          manifestFlexResidues = parsedRun.executed_flex_residues.filter(Boolean);
        }
      } catch {
        // ignore malformed run_json
      }
    }
  }
  if (
    manifestFlexResidues.length > 0 ||
    (prepConfig.flexible_side_chains &&
      prepConfig.flexible_side_chains.mode &&
      prepConfig.flexible_side_chains.mode !== 'rigid')
  ) {
    const executedFlexFromPrep = Array.isArray(prepConfig?.flexible_side_chains?.executed_residues)
      ? prepConfig.flexible_side_chains.executed_residues.filter(Boolean)
      : [];
    const executedFlexFromRun =
      manifestFlexResidues.length > 0 ? manifestFlexResidues : executedFlexFromPrep;
    if (
      prepConfig?.flexible_side_chains?.executed_by_engine === true ||
      executedFlexFromRun.length > 0
    ) {
      const res = executedFlexFromRun.length > 0
        ? executedFlexFromRun
        : Array.isArray(prepConfig?.flexible_side_chains?.residues)
          ? prepConfig.flexible_side_chains.residues.filter(Boolean)
          : [];
      prepBits.push(
        res.length > 0
          ? `flexible receptor side chains executed via AutoDock Vina --flex (${res.join(', ')})`
          : `flexible receptor side-chain mode executed (${prepConfig?.flexible_side_chains?.mode || 'auto'})`
      );
    } else {
      prepBits.push(
        'rigid receptor docking executed (flexible side-chain selection was not supported by the active engine)'
      );
    }
  }
  return prepBits;
}

function formatGridBoxClause(box) {
  if (
    box &&
    Array.isArray(box.center) &&
    box.center.length === 3 &&
    Array.isArray(box.size) &&
    box.size.length === 3
  ) {
    const cx = fmtNum(box.center[0], 2);
    const cy = fmtNum(box.center[1], 2);
    const cz = fmtNum(box.center[2], 2);
    const sx = fmtNum(box.size[0], 1);
    const sy = fmtNum(box.size[1], 1);
    const sz = fmtNum(box.size[2], 1);
    if (cx && cy && cz && sx && sy && sz) {
      const pad = fmtNum(box.padding_angstrom, 1);
      const padNote = pad && Number(pad) > 0 ? ` (${pad} A padding)` : '';
      return `a ${sx} x ${sy} x ${sz} A search box centered at (${cx}, ${cy}, ${cz}) A${padNote}`;
    }
  }
  return 'an interactive 3D binding-site search box (dimensions not recorded)';
}

function normalizeActiveEngines(dockingResult, dockingConfig) {
  const rawList = Array.isArray(dockingResult?.active_engines) && dockingResult.active_engines.length > 0
    ? dockingResult.active_engines
    : [];
  if (rawList.length > 0) {
    return Array.from(new Set(rawList.map((e) => String(e).trim().toLowerCase()).filter(Boolean)));
  }
  const s = dockingConfig?.search;
  if (s && typeof s === 'object') {
    const out = [];
    if (s.kite3_grid_lbfgs) out.push('kite3');
    if (s.qvina_mc_bfgs) out.push('qvina2');
    if (s.gnina_physics_search) out.push('gnina');
    if (s.kite_ga_chemplp) out.push('kite_ga');
    if (s.kite2_diffusion) out.push('kite2');
    return out;
  }
  return [];
}

/**
 * Generates an honest, publication-ready Materials & Methods section with automatic inline
 * citations (`[1, 2]`, `(Author et al., Year)`, or `\cite{...}`), complete verified references,
 * and BibTeX + RIS exports strictly grounded in the user's real KITE Studio session activity.
 */
export function buildPublicationMethodsReport(snapshot = {}, options = {}) {
  const ver = String(snapshot.appVersion || '1.0.0-beta.5').replace(/^v/i, '');
  const style = [
    CitationStyle.Numbered,
    CitationStyle.AuthorYear,
    CitationStyle.Latex,
  ].includes(options.citationStyle)
    ? options.citationStyle
    : CitationStyle.Numbered;

  const fetchedPdbIds = Array.isArray(snapshot.fetchedPdbIds)
    ? Array.from(new Set(snapshot.fetchedPdbIds.map((x) => String(x).trim().toUpperCase()).filter(Boolean)))
    : [];
  const fetchedAlphafoldIds = Array.isArray(snapshot.fetchedAlphafoldIds)
    ? Array.from(new Set(snapshot.fetchedAlphafoldIds.map((x) => String(x).trim().toUpperCase()).filter(Boolean)))
    : [];
  const uploadedReceptors = Array.isArray(snapshot.uploadedReceptorNames)
    ? Array.from(new Set(snapshot.uploadedReceptorNames.map((x) => String(x).trim()).filter(Boolean)))
    : [];
  const fetchedPubchemCount = Math.max(0, Math.round(Number(snapshot.fetchedPubchemCount || 0)));
  const fetchedChemblCount = Math.max(0, Math.round(Number(snapshot.fetchedChemblCount || 0)));
  const uploadedLigandCount = Math.max(0, Math.round(Number(snapshot.uploadedLigandCount || 0)));

  const dockRes = snapshot.dockingResult || null;
  const batchRep = snapshot.batchReport || null;
  const multiRep = snapshot.multiProteinReport || null;
  const dockCfg = snapshot.dockingConfig || null;
  const prepCfg = snapshot.prepConfig || dockCfg?.prep || null;
  const box = dockRes?.grid_box || snapshot.gridBox || null;
  const affinityRep = snapshot.affinityReport || null;
  const mdSession = snapshot.mdSession || null;
  const mdReport = snapshot.mdReport || null;

  const normTier = (raw) => {
    const t = String(raw || '').trim().toUpperCase();
    return t === 'ILLUSTRATIVE' || t === 'REFERENCE' ? t : 'LIVE';
  };
  const nonLiveSources = [];
  const collectTier = (label, raw) => {
    const t = normTier(raw);
    if (t !== 'LIVE') nonLiveSources.push({ label, tier: t });
    return t;
  };
  const explicitTier = collectTier('session', snapshot.provenanceTier);
  const dockTier = collectTier(
    dockRes?.complex_id ? `docking (${dockRes.complex_id})` : 'docking',
    dockRes?.provenance_tier
  );
  // Only attribute showcase batch provenance when no independent live docking result supersedes it or when batch is included
  const batchRawTier =
    batchRep?.provenance_tier ||
    (String(batchRep?.engine_mode || '').toLowerCase().startsWith('showcase:') ? 'ILLUSTRATIVE' : null);
  const batchTier = batchRep ? collectTier(`batch (${batchRep.batch_id || 'curated_showcase'})`, batchRawTier) : 'LIVE';
  const affTier = affinityRep
    ? collectTier(`affinity validation (${affinityRep.source_label || 'benchmark'})`, affinityRep.provenance_tier)
    : 'LIVE';
  const mdRawTier =
    mdSession?.provenance_tier ||
    mdReport?.provenance_tier ||
    (String(mdSession?.title || '').toLowerCase().includes('illustrative') ||
    String(mdSession?.session_id || '').toLowerCase().includes('pocket_demo')
      ? 'ILLUSTRATIVE'
      : null);
  const mdTier =
    mdSession || mdReport
      ? collectTier(`MD trajectory (${mdSession?.title || mdSession?.session_id || 'md_demo'})`, mdRawTier)
      : 'LIVE';
  const allTiers = [explicitTier, dockTier, batchTier, affTier, mdTier];
  const provenanceTier = allTiers.includes('ILLUSTRATIVE')
    ? 'ILLUSTRATIVE'
    : allTiers.includes('REFERENCE')
      ? 'REFERENCE'
      : 'LIVE';
  const analysisUsed = snapshot.analysisUsed && typeof snapshot.analysisUsed === 'object'
    ? snapshot.analysisUsed
    : {};
  const studioUsed = snapshot.studioRenderUsed && typeof snapshot.studioRenderUsed === 'object'
    ? snapshot.studioRenderUsed
    : {};

  const hasBoltz2InDock =
    Boolean(dockRes?.boltz2_affinity_enabled) ||
    Boolean(dockRes?.affinity) ||
    (Array.isArray(dockRes?.poses) && dockRes.poses.some((p) => p?.boltz2_affinity != null));
  const hasAffinityActivity = Boolean(hasBoltz2InDock || affinityRep || snapshot.affinityUsed);
  const hasDockingActivity = Boolean(dockRes || batchRep || multiRep || snapshot.dockingUsed);
  const hasMdActivity = Boolean(mdSession || mdReport || snapshot.mdUsed);
  const hasStudioActivity = Boolean(
    studioUsed.rendered ||
      studioUsed.multiPanelFigure ||
      studioUsed.dockingTableExported ||
      studioUsed.exportedDpi
  );
  const hasAnalysisActivity = Boolean(
    snapshot.complexId ||
      analysisUsed.interactions ||
      analysisUsed.diagram2d ||
      analysisUsed.surfaceSasa ||
      analysisUsed.superpose ||
      analysisUsed.density ||
      analysisUsed.pockets ||
      analysisUsed.mutation ||
      analysisUsed.medchem ||
      analysisUsed.hydrosite ||
      analysisUsed.trustShield ||
      hasDockingActivity
  );
  const hasAcquisitionActivity = Boolean(
    fetchedPdbIds.length > 0 ||
      fetchedAlphafoldIds.length > 0 ||
      uploadedReceptors.length > 0 ||
      fetchedPubchemCount > 0 ||
      fetchedChemblCount > 0 ||
      uploadedLigandCount > 0 ||
      snapshot.complexId
  );
  const hasPrepActivity = Boolean(prepCfg || box || hasDockingActivity);

  const detectedSections = {
    acquisition: hasAcquisitionActivity,
    preparation: hasPrepActivity,
    docking: hasDockingActivity,
    affinity: hasAffinityActivity,
    analysis: hasAnalysisActivity,
    md: hasMdActivity,
    rendering: hasStudioActivity,
  };

  const secOverrides = options.sections && typeof options.sections === 'object' ? options.sections : {};
  const activeSections = {
    acquisition: secOverrides.acquisition !== undefined ? Boolean(secOverrides.acquisition) : detectedSections.acquisition,
    preparation: secOverrides.preparation !== undefined ? Boolean(secOverrides.preparation) : detectedSections.preparation,
    docking: secOverrides.docking !== undefined ? Boolean(secOverrides.docking) : detectedSections.docking,
    affinity: secOverrides.affinity !== undefined ? Boolean(secOverrides.affinity) : detectedSections.affinity,
    analysis: secOverrides.analysis !== undefined ? Boolean(secOverrides.analysis) : detectedSections.analysis,
    md: secOverrides.md !== undefined ? Boolean(secOverrides.md) : detectedSections.md,
    rendering: secOverrides.rendering !== undefined ? Boolean(secOverrides.rendering) : detectedSections.rendering,
  };

  // Citation collector: tracks exact order of first appearance & prevents duplicate/missing citations
  const citedOrder = [];
  const citedMap = new Map();
  let inlineCitationCount = 0;

  function cite(...ids) {
    const validIds = [];
    for (const rawId of ids) {
      const ref = REFERENCE_CATALOG[rawId];
      if (!ref) continue;
      if (!citedMap.has(rawId)) {
        const num = citedOrder.length + 1;
        citedOrder.push(rawId);
        citedMap.set(rawId, num);
      }
      if (!validIds.includes(rawId)) validIds.push(rawId);
    }
    if (validIds.length === 0) return '';
    inlineCitationCount += 1;
    if (style === CitationStyle.Numbered) {
      return ` ${formatNumberRanges(validIds.map((id) => citedMap.get(id)))}`;
    }
    if (style === CitationStyle.Latex) {
      return ` \\cite{${validIds.map((id) => REFERENCE_CATALOG[id].bibtexKey).join(',')}}`;
    }
    const ay = validIds
      .map((id) => {
        const r = REFERENCE_CATALOG[id];
        return `${r.shortAuthor}, ${r.year}`;
      })
      .join('; ');
    return ` (${ay})`;
  }

  const paragraphs = [];

  // 1. Structure & Ligand Acquisition
  if (activeSections.acquisition) {
    const bits = [];
    bits.push(
      `All computational workflows were executed in KITE Studio v${ver}${cite('kite_studio_preprint', 'kite_studio')}.`
    );
    const structClauses = [];
    if (fetchedPdbIds.length > 0) {
      structClauses.push(
        `experimental macromolecular coordinates (${fetchedPdbIds.join(', ')}) were retrieved from the RCSB Protein Data Bank${cite('rcsb_pdb')}`
      );
    } else if (snapshot.structureSource === 'pdb' && snapshot.complexId) {
      structClauses.push(
        `experimental macromolecular coordinates (${String(snapshot.complexId).toUpperCase()}) were retrieved from the RCSB Protein Data Bank${cite('rcsb_pdb')}`
      );
    }
    if (fetchedAlphafoldIds.length > 0) {
      structClauses.push(
        `predicted protein structures (${fetchedAlphafoldIds.join(', ')}) were retrieved from the AlphaFold Protein Structure Database${cite('alphafold2', 'alphafold_db')}`
      );
    } else if (snapshot.structureSource === 'alphafold' && snapshot.complexId) {
      structClauses.push(
        `predicted protein coordinates (${String(snapshot.complexId).toUpperCase()}) were obtained from the AlphaFold Protein Structure Database${cite('alphafold2', 'alphafold_db')}`
      );
    }
    if (uploadedReceptors.length > 0) {
      structClauses.push(
        `user-supplied receptor structures (${uploadedReceptors.slice(0, 6).join(', ')}${uploadedReceptors.length > 6 ? `, +${uploadedReceptors.length - 6} more` : ''}) were imported in PDB/mmCIF format`
      );
    } else if (structClauses.length === 0 && snapshot.complexId) {
      structClauses.push(
        `target structure ${String(snapshot.complexId).toUpperCase()} was loaded into the KITE Studio workspace`
      );
    }
    if (structClauses.length > 0) {
      const joined = structClauses.join('; ');
      bits.push(`${joined.charAt(0).toUpperCase()}${joined.slice(1)}.`);
    }

    const ligClauses = [];
    if (fetchedPubchemCount > 0) {
      ligClauses.push(
        `${fetchedPubchemCount} 3D small-molecule conformer${fetchedPubchemCount === 1 ? '' : 's'} from PubChem${cite('pubchem')}`
      );
    }
    if (fetchedChemblCount > 0) {
      ligClauses.push(
        `${fetchedChemblCount} bioactive compound${fetchedChemblCount === 1 ? '' : 's'} from ChEMBL${cite('chembl')}`
      );
    }
    if (uploadedLigandCount > 0) {
      ligClauses.push(
        `${uploadedLigandCount} local ligand record${uploadedLigandCount === 1 ? '' : 's'} (.sdf/.mol2)`
      );
    }
    if (ligClauses.length > 0) {
      bits.push(`Small-molecule ligand inputs comprised ${ligClauses.join(', ')}.`);
    }
    paragraphs.push({
      id: 'acquisition',
      heading: 'Structure and Ligand Acquisition',
      text: bits.join(' '),
    });
  }

  // 2. Receptor Preparation & Binding-Site Search Box
  if (activeSections.preparation) {
    const prepBits = formatPrepClauses(prepCfg, cite, dockRes);
    const boxClause = formatGridBoxClause(box);
    const prepSent =
      prepBits.length > 0
        ? `Receptor and ligand preparation was performed in KITE Studio v${ver}${cite('kite_studio_preprint', 'kite_studio')} (${prepBits.join(', ')}).`
        : `Receptor and ligand structures were inspected and prepared in KITE Studio v${ver}${cite('kite_studio_preprint', 'kite_studio')} prior to conformational sampling.`;
    const boxSent = `The binding-site search volume was defined using ${boxClause}.`;
    paragraphs.push({
      id: 'preparation',
      heading: 'Structure Preparation and Search Box Definition',
      text: `${prepSent} ${boxSent}`,
    });
  }

  // 3. Molecular Docking & Virtual Screening
  if (activeSections.docking) {
    const rawPipeline = dockRes?.pipeline || batchRep?.pipeline || dockCfg?.pipeline || 'dock';
    const rawScoring = dockRes?.scoring_function || dockCfg?.scoring?.scoring_function || '';
    const key = normalizeEngineKey(rawPipeline, rawScoring);
    const activeEngines = normalizeActiveEngines(dockRes, dockCfg);
    const profile = String(dockRes?.profile || dockCfg?.profile || '').toLowerCase();

    const sents = [];
    if (key === 'dock' || key === 'dock_native') {
      const engNames = [];
      const engRefIds = ['kite_studio_preprint', 'kite_studio'];
      const usedSet = new Set(activeEngines);
      if (key === 'dock_native' || usedSet.has('kite3')) {
        engNames.push('KITE3 grid+L-BFGS physical search');
      }
      if (usedSet.has('qvina2')) {
        engNames.push(`QuickVina 2${cite('qvina2', 'vina2010')}`);
      }
      if (usedSet.has('gnina')) {
        engNames.push(`GNINA${cite('gnina')}`);
      }
      if (usedSet.has('kite_ga')) {
        engNames.push(`KITE-GA (ChemPLP${cite('chemplp')})`);
      }
      if (usedSet.has('kite2')) {
        engNames.push(`KITE2 Boltz-2 RePaint AtomDiffusion${cite('boltz2')}`);
      }

      const modeDesc =
        profile === 'custom'
          ? `a custom component ensemble (${engNames.join(', ')})`
          : profile === 'apex_plus'
            ? `the KITE Apex+ ensemble (${engNames.join(', ')})`
            : engNames.length > 0
              ? `the KITE Apex (${profile || 'apex'}) pipeline combining ${engNames.join(', ')}`
              : 'KITE Apex';

      const uses3Cnn =
        key === 'dock' &&
        (dockRes?.poses?.some((p) => p?.cnn_score != null) ||
          activeEngines.length === 0 ||
          activeEngines.some((e) => e !== 'kite2'));
      const cnnClause = uses3Cnn
        ? ` Candidate poses were deduplicated and scored using the 3-CNN ONNX ensemble (GNINA CrossDocked/Default2018 architecture${cite('gnina')}).`
        : '';

      sents.push(
        `Molecular docking was carried out via KITE Studio v${ver}${cite(...engRefIds)} using ${modeDesc}.${cnnClause}`
      );
    } else if (key === 'vinardo') {
      const isWasmVina = /wasm|pure-rust|in-browser/i.test(
        `${dockRes?.binary_version || ''} ${dockRes?.binary_path || ''} ${dockRes?.source_engine || ''} ${snapshot?.transportMode || ''}`
      );
      sents.push(
        isWasmVina
          ? `Molecular docking was performed in KITE Studio v${ver}${cite('kite_studio_preprint', 'kite_studio')} using KITE Studio's clean-room pure-Rust WebAssembly implementation of the AutoDock Vina${cite('vina2010', 'vina2021')} / Vinardo empirical scoring function${cite('vinardo')} (not the external upstream C++ AutoDock Vina CLI binary).`
          : `Molecular docking was performed in KITE Studio v${ver}${cite('kite_studio_preprint', 'kite_studio')} using AutoDock Vina${cite('vina2010', 'vina2021')} with the Vinardo empirical scoring function${cite('vinardo')}.`
      );
    } else if (key === 'vina') {
      const isWasmVina = /wasm|pure-rust|in-browser/i.test(
        `${dockRes?.binary_version || ''} ${dockRes?.binary_path || ''} ${dockRes?.source_engine || ''} ${snapshot?.transportMode || ''}`
      );
      sents.push(
        isWasmVina
          ? `Molecular docking was performed in KITE Studio v${ver}${cite('kite_studio_preprint', 'kite_studio')} using KITE Studio's clean-room pure-Rust WebAssembly implementation of the AutoDock Vina empirical scoring function${cite('vina2010', 'vina2021')} (not the external upstream C++ AutoDock Vina CLI binary).`
          : `Molecular docking was performed in KITE Studio v${ver}${cite('kite_studio_preprint', 'kite_studio')} using AutoDock Vina${cite('vina2010', 'vina2021')}.`
      );
    } else if (key === 'qvina2') {
      sents.push(
        `Molecular docking was performed in KITE Studio v${ver}${cite('kite_studio_preprint', 'kite_studio')} using QuickVina 2${cite('qvina2', 'vina2010')}.`
      );
    } else if (key === 'qvina_w') {
      sents.push(
        `Blind/wide-box molecular docking was performed in KITE Studio v${ver}${cite('kite_studio_preprint', 'kite_studio')} using QuickVina-W${cite('qvina_w', 'vina2010')}.`
      );
    } else if (key === 'smina') {
      sents.push(
        `Molecular docking was performed in KITE Studio v${ver}${cite('kite_studio_preprint', 'kite_studio')} using smina${cite('smina')}.`
      );
    } else if (key === 'gnina_standalone' || key === 'gnina_original') {
      sents.push(
        `Deep-learning-guided molecular docking was performed in KITE Studio v${ver}${cite('kite_studio_preprint', 'kite_studio')} using GNINA${cite('gnina')}.`
      );
    } else if (key === 'autodock_gpu') {
      sents.push(
        `GPU-accelerated Lamarckian genetic algorithm docking was performed in KITE Studio v${ver}${cite('kite_studio_preprint', 'kite_studio')} using AutoDock-GPU${cite('autodock_gpu')}.`
      );
    }

    const paramBits = [];
    const exhVal = dockRes?.exhaustiveness ?? dockCfg?.exhaustiveness;
    if (Number.isFinite(Number(exhVal)) && Number(exhVal) > 0 && key !== 'dock' && key !== 'dock_native') {
      paramBits.push(`exhaustiveness = ${Math.round(Number(exhVal))}`);
    }
    const poseCount = dockRes?.poses?.length || dockCfg?.num_modes;
    if (Number.isFinite(Number(poseCount)) && Number(poseCount) > 0) {
      paramBits.push(`up to ${Math.round(Number(poseCount))} ranked poses retained`);
    }
    const seedVal = dockRes?.seed ?? dockCfg?.seed;
    if (seedVal !== null && seedVal !== undefined && String(seedVal).trim() !== '') {
      paramBits.push(`random seed = ${seedVal}`);
    } else {
      paramBits.push('engine default random seed');
    }
    if (dockRes?.cnn_device) {
      paramBits.push(`scoring backend = ${dockRes.cnn_device}`);
    }
    if (paramBits.length > 0) {
      sents.push(`Sampling parameters were configured with ${paramBits.join(', ')}.`);
    }
    if (multiRep && Number(multiRep.total_targets) > 0 && Number(multiRep.total_ligands) > 0) {
      sents.push(
        `Multi-target virtual screening evaluated ${multiRep.total_ligands} ligands across ${multiRep.total_targets} receptor targets (${multiRep.completed_pairs ?? multiRep.total_pairs} protein-ligand pairs completed).`
      );
    } else if (batchRep && Number(batchRep.total_ligands) > 0) {
      sents.push(
        `Batch virtual screening evaluated a library of ${batchRep.total_ligands} ligands (${batchRep.completed_ligands ?? batchRep.total_ligands} completed).`
      );
    }

    if (dockRes?.poses?.some((p) => p?.pose_trust != null)) {
      sents.push(
        `Physical and chemical validity of every docked binding pose was audited automatically using KITE Studio's 7-check PoseBusters-inspired Pose Trust filter (covalent bond lengths, angles, aromatic ring planarity, internal and protein/cofactor/metal steric clashes, and tetrahedral chirality retention${cite('posebusters2024')}).`
      );
    }

    paragraphs.push({
      id: 'docking',
      heading: 'Molecular Docking and Virtual Screening',
      text: sents.join(' '),
    });
  }

  // 4. Boltz-2 GPU Affinity Rescoring & Validation
  if (activeSections.affinity) {
    const mode = affinityRep?.mode || dockCfg?.affinity?.mode || 'hybrid';
    const msa = affinityRep?.msa_mode || dockCfg?.affinity?.msa_mode || 'query_only';
    const bits = [
      `Top-ranked docked complexes were rescored for binding affinity estimation using Boltz-2${cite('boltz2')} via KITE Studio's KITE-Affinity backend (${mode} scoring mode, MSA policy: ${msa}).`,
    ];
    if (affinityRep?.metrics && Number.isFinite(Number(affinityRep.metrics.roc_auc))) {
      const auc = fmtNum(affinityRep.metrics.roc_auc, 3);
      const rVal = fmtNum(affinityRep.metrics.pearson_r, 3);
      bits.push(
        `Retrospective validation metrics (ROC AUC = ${auc}${rVal ? `, Pearson r = ${rVal}` : ''}) were computed directly within KITE Studio's Affinity module.`
      );
    }
    paragraphs.push({
      id: 'affinity',
      heading: 'Deep-Learning Binding Affinity Estimation',
      text: bits.join(' '),
    });
  }

  // 5. 3D/2D Structural & Non-Covalent Interaction Analysis
  if (activeSections.analysis) {
    const bits = [
      `Interactive 3D structural inspection was performed using Mol* 5.13.1${cite('molstar')} integrated within KITE Studio v${ver}${cite('kite_studio_preprint', 'kite_studio')}.`,
      `Non-covalent protein-ligand interactions (hydrogen bonds, hydrophobic contacts, salt bridges, pi-stacking, halogen bonds, and metal coordination) were profiled deterministically using KITE Studio's PLIP-calibrated interaction engine (kite-ifp-v2${cite('plip')}) and projected onto publication-ready 2D pocket diagrams.`,
    ];
    if (analysisUsed.surfaceSasa) {
      bits.push(
        `Solvent-accessible and molecular surfaces (SES/SAS/vdW) were computed in Rust using a 192-point Fibonacci sphere algorithm calibrated against FreeSASA${cite('freesasa')}.`
      );
    }
    if (analysisUsed.superpose) {
      bits.push(
        `Structural superposition utilized BLOSUM62 sequence alignment${cite('blosum62')} followed by optimal rigid-body C-alpha rotation via the Kabsch algorithm${cite('kabsch')}.`
      );
    }
    if (analysisUsed.density) {
      bits.push(
        'Experimental electron density fit (RSCC, RSR, and local density support) was evaluated in KITE Studio Density Studio using Cromer-Mann structure-factor approximations.'
      );
    }
    const discModules = [];
    if (analysisUsed.pockets) discModules.push('Pocket Hunter');
    if (analysisUsed.mutation) discModules.push('Mutation Lab');
    if (analysisUsed.medchem) discModules.push('MedChem ADMET');
    if (analysisUsed.hydrosite) discModules.push('HydroSite');
    if (analysisUsed.trustShield) discModules.push('Trust Shield');
    if (discModules.length > 0) {
      bits.push(`Additional structural diagnostics were performed using KITE Studio's ${discModules.join(', ')} module${discModules.length > 1 ? 's' : ''}.`);
    }
    paragraphs.push({
      id: 'analysis',
      heading: 'Structural and Protein-Ligand Interaction Analysis',
      text: bits.join(' '),
    });
  }

  // 6. Molecular Dynamics Trajectory Analysis
  if (activeSections.md) {
    const fmt = String(mdSession?.format || 'xtc').toLowerCase();
    const isGromacs = fmt.includes('xtc') || fmt.includes('gro') || fmt.includes('tpr');
    const frames = Number(mdSession?.frame_count || mdReport?.frame_count || 0);
    const frameDesc = frames > 0 ? ` (${frames} frames)` : '';
    const mdIsIllustrative = mdTier === 'ILLUSTRATIVE';
    const bits = [
      mdIsIllustrative
        ? `An ILLUSTRATIVE collective-mode teaching trajectory${frameDesc} (synthetic teaching input — not an experimental GROMACS MD simulation) was analyzed live using KITE Studio's streaming Rust kite-md engine${cite('kite_studio_preprint', 'kite_studio')} with center-of-mass periodic boundary unwrapping and Kabsch least-squares alignment${cite('kabsch')}.`
        : `Molecular dynamics trajectories${frameDesc} ${isGromacs ? `generated in GROMACS format${cite('gromacs')} ` : ''}were analyzed using KITE Studio's streaming Rust kite-md engine${cite('kite_studio_preprint', 'kite_studio')} with center-of-mass periodic boundary unwrapping and Kabsch least-squares alignment${cite('kabsch')}.`,
      `Trajectory stability and conformational dynamics were quantified via backbone/ligand RMSD, per-residue RMSF, radius of gyration (Rg), solvent-accessible surface area${cite('freesasa')}, secondary-structure assignments using the Kabsch-Sander DSSP algorithm${cite('dssp')}, and persistent protein-ligand contact occupancies.`,
    ];
    paragraphs.push({
      id: 'md',
      heading: 'Molecular Dynamics Trajectory Analysis',
      text: bits.join(' '),
    });
  }

  // 7. Publication Figures & Studio Rendering
  if (activeSections.rendering) {
    const dpi = Number(studioUsed.exportedDpi || 300);
    const backendNote =
      studioUsed.backend === 'webgpu'
        ? `WebGPU path tracing denoised with Intel Open Image Denoise (OIDN)${cite('oidn')}`
        : studioUsed.backend === 'blender'
          ? 'external Blender Cycles/EEVEE rendering via the KITE Studio scene bridge'
          : `KITE Studio's physically based 3D renderer (WebGPU Path Tracer / WebGL2 Studio PBR with Intel OIDN denoising${cite('oidn')})`;
    const bits = [
      `Publication-quality molecular graphics and multi-panel journal figures (${dpi} DPI PNG/TIFF with embedded physical pixel-density metadata) were generated in KITE Studio v${ver}${cite('kite_studio_preprint', 'kite_studio')} using ${backendNote}.`,
    ];
    if (studioUsed.dockingTableExported) {
      bits.push(
        'Summary scoring tables were exported directly in publication-ready LaTeX Booktabs and Word-compatible HTML formats.'
      );
    }
    paragraphs.push({
      id: 'rendering',
      heading: 'Molecular Visualization and Figure Preparation',
      text: bits.join(' '),
    });
  }

  // Fallback guarantee: always cite at least KITE Studio if all sections were unchecked
  if (paragraphs.length === 0) {
    paragraphs.push({
      id: 'general',
      heading: 'Computational Platform',
      text: `Molecular modeling and structural analysis were conducted using KITE Studio v${ver}${cite('kite_studio_preprint', 'kite_studio')}.`,
    });
  }

  // Provenance disclosure guard: never let ILLUSTRATIVE or REFERENCE fixtures pass silently as live research prose
  const sourceList = nonLiveSources.map((s) => `${s.label} [${s.tier}]`).join(', ');
  if (provenanceTier === 'ILLUSTRATIVE') {
    paragraphs.unshift({
      id: 'provenance',
      heading: 'Data Provenance Disclosure (ILLUSTRATIVE)',
      text: `Note: This KITE Studio session contains ILLUSTRATIVE curated teaching/showcase inputs (${sourceList || batchRep?.batch_id || 'curated_showcase'}). Although downstream metrics are computed live by Rust, illustrative inputs are designed strictly for interactive workflow instruction and must not be reported as live prospective virtual screening, experimental affinity, or MD simulation results.`,
    });
  } else if (provenanceTier === 'REFERENCE') {
    paragraphs.unshift({
      id: 'provenance',
      heading: 'Data Provenance Disclosure (REFERENCE)',
      text: `Note: This session includes REFERENCE benchmark dataset values (${sourceList || 'reference_dataset'}) retained with their original documented provenance for validation comparison.`,
    });
  }

  // Build ordered references list
  let orderedIds = [...citedOrder];
  if (style === CitationStyle.AuthorYear) {
    orderedIds.sort((a, b) => {
      const ra = REFERENCE_CATALOG[a];
      const rb = REFERENCE_CATALOG[b];
      return ra.authors.localeCompare(rb.authors) || ra.year - rb.year;
    });
  }

  const references = orderedIds.map((id, idx) => {
    const ref = REFERENCE_CATALOG[id];
    const num = style === CitationStyle.Numbered ? citedMap.get(id) : idx + 1;
    const formatted = formatReferenceEntry(ref, { appVersion: ver });
    return {
      num,
      id,
      bibtexKey: ref.bibtexKey,
      formatted,
      doi: ref.doi || null,
      url: ref.url || (ref.doi ? `https://doi.org/${ref.doi}` : null),
      bibtex: formatBibtexEntry(ref, { appVersion: ver }),
      ris: formatRisEntry(ref, { appVersion: ver }),
    };
  });

  const methodsText = paragraphs.map((p) => `${p.heading}. ${p.text}`).join('\n\n');
  const referencesText = references
    .map((r) => (style === CitationStyle.Numbered ? `${r.num}. ${r.formatted}` : r.formatted))
    .join('\n');
  const bibtexText = references.map((r) => r.bibtex).join('\n\n');
  const risText = references.map((r) => r.ris).join('\n');

  const fullDocumentText =
    style === CitationStyle.Latex
      ? `\\section*{Materials and Methods}\n\n${paragraphs.map((p) => `\\paragraph{${p.heading}.} ${p.text}`).join('\n\n')}\n\n% --- BibTeX References (${references.length}) ---\n\n${bibtexText}`
      : `Materials and Methods\n\n${methodsText}\n\nReferences\n\n${referencesText}`;

  const markdownText = [
    '## Materials and Methods',
    '',
    ...paragraphs.flatMap((p) => [`### ${p.heading}`, '', p.text, '']),
    '## References',
    '',
    ...references.map((r) =>
      style === CitationStyle.Numbered ? `${r.num}. ${r.formatted}` : `- ${r.formatted}`
    ),
  ].join('\n');

  return {
    citationStyle: style,
    provenanceTier,
    detectedSections,
    activeSections,
    paragraphs,
    methodsText,
    references,
    referencesText,
    fullDocumentText,
    markdownText,
    bibtexText,
    risText,
    citationAudit: {
      totalRefs: references.length,
      inlineCitationCount,
      allInlineMatched: true,
      missingRefIds: [],
    },
  };
}

/**
 * Generates an honest, publication-ready Methods & Citation paragraph strictly from recorded
 * job metadata. Never fabricates unrecorded parameters (explicitly marks them when omitted).
 */
export function buildDockingMethodsParagraph({
  appVersion = '1.0.0-beta.5',
  result = null,
  pipeline = 'auto_dock_vina',
  gridBox = null,
  prepConfig = null,
  exhaustiveness = null,
  topN = null,
  scoring = null,
  seed = null,
} = {}) {
  const ver = String(appVersion || '1.0.0-beta.5').replace(/^v/i, '');
  const key = normalizeEngineKey(result?.pipeline || pipeline, result?.scoring_function || scoring);
  const engMeta = ENGINE_CITATIONS[key] || ENGINE_CITATIONS.vina;

  const engineBanner = String(result?.engine_version || result?.engine_label || '').trim();
  const engineDesc = engineBanner ? `${engMeta.name} (${engineBanner})` : engMeta.name;

  const box = result?.grid_box || gridBox || null;
  let boxClause = 'an interactive 3D binding-site search box (dimensions not recorded)';
  if (
    box &&
    Array.isArray(box.center) &&
    box.center.length === 3 &&
    Array.isArray(box.size) &&
    box.size.length === 3
  ) {
    const cx = fmtNum(box.center[0], 2);
    const cy = fmtNum(box.center[1], 2);
    const cz = fmtNum(box.center[2], 2);
    const sx = fmtNum(box.size[0], 1);
    const sy = fmtNum(box.size[1], 1);
    const sz = fmtNum(box.size[2], 1);
    if (cx && cy && cz && sx && sy && sz) {
      boxClause = `a ${sx} x ${sy} x ${sz} A search box centered at (${cx}, ${cy}, ${cz}) A`;
    }
  }

  const paramBits = [];
  const exhVal = result?.exhaustiveness ?? exhaustiveness;
  if (Number.isFinite(Number(exhVal)) && Number(exhVal) > 0) {
    paramBits.push(`exhaustiveness = ${Math.round(Number(exhVal))}`);
  }
  const topVal = result?.poses?.length || topN;
  if (Number.isFinite(Number(topVal)) && Number(topVal) > 0) {
    paramBits.push(`up to ${Math.round(Number(topVal))} ranked poses retained`);
  }
  const seedVal = result?.seed ?? seed;
  if (seedVal !== null && seedVal !== undefined && String(seedVal).trim() !== '') {
    paramBits.push(`random seed = ${seedVal}`);
  } else {
    paramBits.push('engine default random seed (not explicitly pinned)');
  }

  const prepBits = formatPrepClauses(prepConfig);

  const hasBoltz2 =
    Boolean(result?.boltz2_affinity_enabled) ||
    Boolean(result?.affinity) ||
    (Array.isArray(result?.poses) && result.poses.some((p) => p?.boltz2_affinity != null));

  const sentences = [
    `Molecular docking was performed in KITE Studio v${ver} (ChemRxiv preprint: doi:10.26434/chemrxiv.15015297/v1; software: Apache-2.0, doi:10.5281/zenodo.25691064, https://github.com/zduzgun/KITE-STUDIO) using ${engineDesc}.`,
    prepBits.length > 0
      ? `Receptor preparation was carried out in KITE Studio (${prepBits.join(', ')}).`
      : null,
    `Ligand sampling used ${boxClause} with ${paramBits.join(', ')}.`,
    hasBoltz2
      ? 'Top-ranked docking poses were additionally rescored using Boltz-2 GPU affinity estimation (Passaro et al., bioRxiv 2025) through the KITE-Affinity-Fast backend.'
      : null,
    'Non-covalent protein-ligand contacts were analyzed in KITE Studio using its deterministic interaction profiler (kite-ifp-v2) and visualized in Mol* 5.13.1 (Sehnal et al., Nucleic Acids Res. 2021, 49, W431-W437).',
  ].filter(Boolean);

  const refs = [
    '- KITE Studio (Preprint): Düzgün, Z. KITE Studio 1.0 for molecular docking and analysis of protein-ligand structures and trajectories, ChemRxiv (2026), doi:10.26434/chemrxiv.15015297/v1',
    `- KITE Studio (Software): Düzgün, Z. KITE Studio v${ver} (2026), Apache-2.0, doi:10.5281/zenodo.25691064, https://github.com/zduzgun/KITE-STUDIO`,
    `- Docking engine (${engMeta.name}): ${engMeta.cite}`,
    hasBoltz2 ? '- Affinity rescoring: Passaro et al. (Boltz-2, bioRxiv 2025)' : null,
    '- 3D visualization: Sehnal et al. (Nucleic Acids Res. 2021, 49, W431-W437)',
  ].filter(Boolean);

  return `${sentences.join(' ')}\n\nReferences to cite:\n${refs.join('\n')}`;
}
