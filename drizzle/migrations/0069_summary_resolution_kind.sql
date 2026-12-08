-- New letter type: UK summary resolution communication (FCA DISP 1.5.4R).
-- On its own so the new enum value is committed before 0070 uses it. Safe to re-run.
ALTER TYPE public.template_kind ADD VALUE IF NOT EXISTS 'summary_resolution';
