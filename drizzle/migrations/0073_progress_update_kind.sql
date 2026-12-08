-- New letter type: progress update (Ireland CPC 2025 Reg 105(4)(d)). On its own so the new enum value
-- is committed before 0074 uses it. Safe to re-run.
ALTER TYPE public.template_kind ADD VALUE IF NOT EXISTS 'progress_update';
