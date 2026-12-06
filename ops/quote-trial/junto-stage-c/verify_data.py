"""SELECT-only Stage C acceptance. No restore, migration, publish or cleanup.

--references-only is safe against the existing rehearsal. Full verification is
only for the NEW formal project, before any app startup/login metadata changes.
"""
import argparse
import json
from pathlib import Path
import sys

from common import (APP_IMAGE, ROOT, TARGET_PROJECT, REHEARSAL_PROJECT, hostname,
                    inspect, load_plan, require, run, sha, sql, verify_bundle)


def normalized(value):
    if isinstance(value, dict):
        return {k: sorted(v[1:-1].split(',')) if k == 'acl' and isinstance(v, str)
                and v.startswith('{') and v.endswith('}') else normalized(v) for k, v in value.items()}
    if isinstance(value, list):
        return [normalized(v) for v in value]
    return value


def closure(project):
    result = json.loads(sql(project, Path(__file__).with_name('reference-closure.sql').read_text()))
    require(all(v == 0 for v in result.values()), 'reference_or_constraint_failure')
    return result


def verify(plan, bundle, manifest_sha):
    m = verify_bundle(bundle, manifest_sha)
    rows = inspect(TARGET_PROJECT)
    require('database' in rows and not any(rows.get(k, {}).get('State', {}).get('Running', False)
            for k in ['app', 'gateway']), 'pre_start_validation_required')
    # Reuse original SHA multiset verifier; it does not contact an upstream.
    source_scripts = Path(plan['opsSource']) / 'scripts'
    require(source_scripts.is_absolute() and source_scripts.is_dir(), 'reviewed_source_required')
    sys.path.insert(0, str(source_scripts))
    from issue174_storage_restore_verify import fenced_snapshot_sql, compare_snapshot
    expected = json.loads((bundle / 'database-snapshot.json').read_text())
    actual = compare_snapshot(sql(TARGET_PROJECT, fenced_snapshot_sql(), timeout=600), expected)
    require(len(actual) == 148 and len(actual['sequences']['values']) == 5, 'table_sequence_count_changed')
    catalog = json.loads(sql(TARGET_PROJECT, Path(__file__).with_name('catalog-proof.sql').read_text()))
    require(normalized(catalog) == normalized(json.loads((bundle / 'source-catalog.private.json').read_text())),
            'catalog_owner_acl_or_definition_mismatch')
    ledger = json.loads(sql(TARGET_PROJECT, 'BEGIN READ ONLY; SELECT json_agg(json_build_object(\'filename\',filename,\'checksum\',checksum) ORDER BY version) FROM schema_migrations; COMMIT;'))
    require(ledger == json.loads((bundle / 'migration-checksums.json').read_text()) and len(ledger) == 66, 'ledger_mismatch')
    # Frozen business image is already running in the retained rehearsal: read
    # its actual bytes via exec, never create a container or use a CRLF archive.
    reader = inspect(REHEARSAL_PROJECT)['app']
    require(reader['Image'] == APP_IMAGE, 'image_reader_mismatch')
    js = "const fs=require('fs'),c=require('crypto'),p='/app/database/migrations/';console.log(JSON.stringify(fs.readdirSync(p).filter(n=>n.endsWith('.sql')).map(filename=>({filename,checksum:c.createHash('sha256').update(fs.readFileSync(p+filename)).digest('hex')}))))"
    image = json.loads(run(['docker', 'exec', reader['Id'], 'node', '-e', js]))
    require({v['filename']: v['checksum'] for v in ledger} == {v['filename']: v['checksum'] for v in image}, 'image_sql_mismatch')
    require(not any(v['filename'].startswith('0068') for v in ledger), 'unapproved_migration')
    objects = json.loads((bundle / 'object-bundle/objects.json').read_text())['objects']
    references = json.loads(sql(TARGET_PROJECT, "BEGIN READ ONLY; SELECT coalesce(jsonb_agg(jsonb_build_object('id',id::text,'provider',storage_provider,'container',storage_container,'key',storage_key,'bytes',byte_size::text,'sha256',sha256) ORDER BY id::text),'[]'::jsonb) FROM quote_attachments WHERE lifecycle='available'; COMMIT;"))
    require(references == objects and len(objects) == m['objects'], 'object_database_reference_mismatch')
    by_id = {o['id']: o for o in objects}
    for protected in plan['protectedAttachments']:
        found = by_id.get(protected['id'])
        require(found and found['sha256'] == protected['sha256'] and int(found['bytes']) == int(protected['bytes']),
                'protected_original_attachment_missing_or_changed')
    baseline = json.loads((bundle / 't0-baseline.private.json').read_text())
    require(expected['sales_orders']['count'] == baseline['orders']
            and expected['quote_center_quotes']['count'] == baseline['quotes']
            and expected['quote_attachments']['count'] == baseline['attachments'], 'baseline_count_mismatch')
    return {'state': 'FINAL_DATABASE_AND_REFERENCE_ACCEPTANCE_PASS', 'targetProject': TARGET_PROJECT,
            'manifestSha256': manifest_sha, 'tables': 147, 'sequences': 5,
            'migrations': 66, 'objects': len(objects), 'allRowsExact': True, 'catalogExact': True,
            'jsonReferenceFailures': closure(TARGET_PROJECT), 'sourceRequests': 0, 'databaseWrites': 0,
            'objectDownloadAcceptance': 'REQUIRES_EXISTING_OBJECTS_RESTORE_RECEIPT_AND_AUTHENTICATED_DOWNLOADS'}


def main():
    p = argparse.ArgumentParser(); p.add_argument('--references-only', action='store_true')
    p.add_argument('--plan'); p.add_argument('--bundle'); p.add_argument('--manifest-sha256')
    a = p.parse_args(); require(hostname() == 'junto-weaveops', 'junto_host_required')
    if a.references_only:
        result = {'state': 'REFERENCE_CLOSURE_PASS', 'checks': closure(REHEARSAL_PROJECT), 'databaseWrites': 0}
    else:
        require(a.plan and a.bundle, 'explicit_final_inputs_required')
        result = verify(load_plan(a.plan), Path(a.bundle), a.manifest_sha256)
    print(json.dumps(result))


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print(json.dumps({'state': 'FAIL_KEEP_GATE_CLOSED', 'code': str(e) if isinstance(e, RuntimeError) else type(e).__name__})); raise SystemExit(1)
