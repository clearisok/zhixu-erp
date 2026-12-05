-- SELECT only. Enumerated Storage v2 JSON edges in 0055/0061/0063/0066;
-- alongside complete row hashes, original constraints, triggers and ACL proof.
BEGIN READ ONLY;
SELECT jsonb_build_object(
 'directoryChunks',(SELECT count(*) FROM ainuoke_catalog_capture_evidence e
   CROSS JOIN LATERAL jsonb_array_elements((e.directory->'discoveryBefore')||(e.directory->'discoveryAfter')) p
   LEFT JOIN ainuoke_catalog_evidence_chunks c ON c.source_key=e.source_key AND c.content_hash=p->>'rowsHash'
   WHERE e.directory->>'schemaVersion'='ainuoke-packed-directory.v1' AND c.content_hash IS NULL),
 'observationJson',(SELECT count(*) FROM ainuoke_contract_observations o
   WHERE o.evidence->>'schemaVersion'='ainuoke-contract-observation.v3'
    AND ((o.evidence->'materials'->>'contentId') IS DISTINCT FROM o.material_content_id::text
      OR (o.evidence->'colors'->>'contentId') IS DISTINCT FROM o.color_content_id::text
      OR o.evidence->>'captureId' IS DISTINCT FROM o.capture_evidence_id::text
      OR NOT EXISTS(SELECT 1 FROM ainuoke_contract_contents c JOIN ainuoke_source_profiles p ON p.source_key=c.source_key
        WHERE c.id=o.material_content_id AND c.kind='materials' AND c.source_key=o.source_key
          AND c.source_id=o.source_id AND c.account_fingerprint=p.account_fingerprint
          AND c.sales_contract_no=o.evidence->>'contract')
      OR NOT EXISTS(SELECT 1 FROM ainuoke_contract_contents c JOIN ainuoke_source_profiles p ON p.source_key=c.source_key
        WHERE c.id=o.color_content_id AND c.kind='colors' AND c.source_key=o.source_key
          AND c.source_id=o.source_id AND c.account_fingerprint=p.account_fingerprint
          AND c.sales_contract_no=o.evidence->>'contract'))),
 'materialSnapshots',(SELECT count(*) FROM ainuoke_material_source_snapshots s
   JOIN ainuoke_source_runs r ON r.id=s.run_id
   WHERE s.snapshots->0->>'schemaVersion'='ainuoke-shared-pages.v1'
    AND ((s.snapshots->0->>'contentId') IS DISTINCT FROM s.material_content_id::text
      OR (s.snapshots->0->>'captureHash') IS DISTINCT FROM s.content_hash
      OR NOT EXISTS(SELECT 1 FROM ainuoke_contract_contents c WHERE c.id=s.material_content_id
        AND c.kind='materials' AND c.source_key=r.source_key AND c.sales_contract_no=s.sales_contract_no))),
 'headMaterialManifest',(SELECT count(*) FROM ainuoke_material_order_heads h
    WHERE h.verified_material_manifest IS NOT NULL AND NOT EXISTS(SELECT 1 FROM ainuoke_contract_contents c
     WHERE c.id::text=h.verified_material_manifest->>'contentId' AND c.source_key=h.source_key AND c.kind='materials')),
 'headObservation',(SELECT count(*) FROM ainuoke_material_order_heads h
    WHERE h.verified_observation_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM ainuoke_contract_observations o
      WHERE o.id=h.verified_observation_id AND o.source_key=h.source_key)),
 'operationEvidence',(SELECT count(*) FROM operation_logs l WHERE l.source_color_content_id IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM ainuoke_contract_contents c JOIN ainuoke_catalog_capture_evidence d
      ON d.id=l.source_directory_capture_id AND d.source_key=c.source_key AND d.account_fingerprint=c.account_fingerprint
      WHERE c.id=l.source_color_content_id AND c.kind='colors')),
 'invalidIndexes',(SELECT count(*) FROM pg_index WHERE NOT indisvalid),
 'unvalidatedFk',(SELECT count(*) FROM pg_constraint WHERE contype='f' AND NOT convalidated)
)::text;
COMMIT;
