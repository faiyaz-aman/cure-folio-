# Carefolio Pre-Pilot Clinical, Security & Regulatory Review Checklist

> **Disclaimer:** Carefolio is an engineering MVP built with English-language synthetic demo data. **It has not undergone clinical validation and makes no claim of regulatory compliance (e.g., HIPAA, HITECH, FDA SaMD, GDPR, or local health-data regulations).**

Before any pilot involving real patients, clinicians, or clinics, all items below must be reviewed and signed off by qualified clinical, security, and legal teams:

---

## 1. Clinical Safety & Human-in-the-Loop Controls
- [ ] **OCR Accuracy Thresholds:** Evaluate the configured Gemini/Vertex Vision OCR + deterministic direction parsing and confidence-tiering against a representative corpus of real clinic prescriptions (printed and handwritten), reporting exact field accuracy and unresolved rates separately.
- [ ] **Strength vs. Dose Verification:** Confirm UI & clinical workflow prevent strength (`500 mg`) from being confused with prescribed dose (`1 tablet`) across all dosage forms (liquids, inhalers, multi-ingredient drugs).
- [ ] **PRN & Taper Safety:** Verify `is_prn` and complex tapering/titration regimens cannot be converted into fixed-time reminders.
- [ ] **Interaction Rule Governance:** Replace synthetic demo rules with a clinically curated, licensed/vetted drug-interaction dataset with documented review dates, ownership, and coverage boundaries. Maintain non-directive wording (never advise starting, stopping, or changing a medication).

## 2. Privacy, Security & Access Control
- [ ] **BAA / Infrastructure Compliance:** Deploy Postgres, Auth, Storage, and the Next.js server/cron runtime only on infrastructure covered by appropriate Business Associate Agreements (BAAs) / Data Processing Agreements, and use Vertex AI (`GEMINI_USE_VERTEX_AI=true`) or a BAA-covered Gemini configuration for real PHI.
- [ ] **RLS & Storage Penetration Testing:** Execute `supabase test db` and external security testing verifying cross-patient, cross-organization, `scheduler` clinical-denial, and direct Storage access denial.
- [ ] **Signed URL TTL & Auditing:** Review signed-URL expiration (default 60s), audit-log retention, tamper-evidence, and access anomaly alerting.
- [ ] **PHI-Free Logs & Caches:** Audit all application logs, crash reporters, analytics, and `public/sw.js` push payloads to confirm zero PHI leakage.
- [ ] **Key & Secret Management:** Rotate all Supabase service-role keys, database credentials, and VAPID keys using a managed secrets vault.

## 3. Operational Reliability & Disaster Recovery
- [ ] **Backup & Point-in-Time Recovery:** Enable automated encrypted Postgres backups and test restore procedures.
- [ ] **Worker Monitoring:** Wire `/health` checks and dead-letter job alerting (`jobs.status = 'dead_letter'`) so failed scans or stalled reminder ticks are triaged promptly.
- [ ] **Time-Zone & DST Audits:** Verify patient IANA time-zone updates and DST boundary behavior across all target regions.

## 4. Legal & Regulatory Review
- [ ] **Regulatory Classification:** Obtain formal legal/regulatory determination on Software as a Medical Device (SaMD) / clinical decision support boundaries (especially around OCR extraction and interaction alerts).
- [ ] **Patient Consent & Notices:** Draft plain-language patient consent, privacy notice, and clinic data-sharing agreements.
