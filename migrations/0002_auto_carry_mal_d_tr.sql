-- Enable auto carry-forward for MAL (Maternity Leave), D (Deputation), and TR (Training)
UPDATE status_types SET auto_carry_forward = 1 WHERE code IN ('MAL', 'D', 'TR');
