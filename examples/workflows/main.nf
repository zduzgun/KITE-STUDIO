// SPDX-License-Identifier: Apache-2.0
// Official KITE Studio Nextflow DSL2 Workflow Template (kite-recipe-v1)

nextflow.enable.dsl = 2

params.targets = ['2HYY', '3HTB', '4DFR']
params.kite_cli = 'kite-cli'
params.fixtures = 'fixtures'
params.outdir = 'results_nf'

process RUN_KITE_RECIPE {
    tag "${target}"
    publishDir "${params.outdir}", mode: 'copy'

    input:
    val target

    output:
    path "${target}_report.json"

    script:
    """
    cat <<EOF > ${target}.recipe.json
    {
      "schema_version": "kite-recipe-v1",
      "name": "nextflow_${target}",
      "seed": 42,
      "steps": [
        {"op": "load_structure", "complex_id": "${target}"},
        {"op": "prep_receptor", "complex_id": "${target}"},
        {"op": "set_box", "complex_id": "${target}", "mode": "auto", "padding_angstrom": 4.0},
        {"op": "analyze_interactions", "complex_id": "${target}"}
      ]
    }
    EOF
    ${params.kite_cli} recipe ${target}.recipe.json --verify --fixtures ${params.fixtures} --out ${target}_report.json
    """
}

workflow {
    Channel.fromList(params.targets) | RUN_KITE_RECIPE
}
