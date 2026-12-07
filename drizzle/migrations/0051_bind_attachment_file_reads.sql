DROP POLICY IF EXISTS "attachments read" ON storage.objects;
CREATE POLICY "attachments read" ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'attachments' AND EXISTS (
    SELECT 1 FROM public.complaint_attachments a
    JOIN public.complaints c ON c.id = a.complaint_id AND c.org_id = a.org_id
    WHERE a.storage_path = objects.name
      AND a.removed_at IS NULL
      AND c.anonymised_at IS NULL
      AND NOT c.privacy_processing
      AND (
        public.has_org_role(c.org_id, ARRAY['org_admin','complaints_manager','qa_reviewer','read_only']::public.app_role[])
        OR (public.has_org_role(c.org_id, ARRAY['agent']::public.app_role[]) AND c.assigned_to = (select auth.uid()))
      )
  )
);