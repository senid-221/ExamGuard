# ExamGuard end-to-end acceptance test

Run this against a staging institution and a non-production database before enabling real examinations.

## Environment
1. Apply migrations `002` through `010` in numerical order.
2. Configure the API with `DATABASE_URL`, `JWT_SECRET`, `IDENTITY_ENCRYPTION_KEY`, and `WEB_ORIGIN`.
3. Configure the web build with `VITE_API_URL`.
4. Serve the web application over HTTPS (or localhost for local development) and allow camera access.
5. Build both apps with `npm install && npm run build`.

## Student identity and exam flow
1. Sign in as an `it_teacher`.
2. Register a test student with a unique SDMS code, full name, a clear front-facing JPEG/PNG/WebP photo, and the school authorization confirmation.
3. Copy the generated temporary password and sign in as that student; change the password when prompted.
4. Publish a test examination for the same institution.
5. Start the examination. Confirm that the camera permission is requested and the local SDMS-to-camera comparison can be submitted.
6. Before teacher approval, verify that the question list is hidden and direct API requests for questions, answer saves, and exam submission are denied.
7. Sign in as a teacher/IT Teacher in the same institution and open **Student identity review**.
8. Confirm the identity. Verify that the student's question list is released and the exam timer begins only after approval.
9. Save an answer, refresh the page, and confirm the answer persists. Submit the examination.
10. Repeat with an uncertain/no-face/multiple-face result. Verify that the teacher can request a rescan or make a documented manual decision.

## Excel marks export
1. Sign in as a teacher, IT Teacher, or Institution Admin.
2. Open **Export student marks**, select the test examination, and download the workbook.
3. Open the `.xlsx` file in Excel or LibreOffice. Confirm there is one worksheet named **Student Marks**, with one row per student and SDMS code, name, exam, marks, total, percentage, status, and submission date.
4. Confirm students who have not started appear as `not_started`, and ungraded scores remain blank.

## Security and fairness checks
- Use two test institutions. A teacher from one institution must not see another institution's students, identity reviews, or marks.
- Verify that camera frames and face descriptors are not present in API requests, logs, or database rows; only the comparison category is sent.
- Test different lighting, camera quality, glasses, and face angles. Treat model results as advisory; never reject a student solely because of the automated score.
- Confirm the school has a lawful basis, student notice/consent process, retention/deletion policy, and a manual identity-verification alternative.

## Scope of automated verification
GitHub Actions currently validates dependency installation and TypeScript/Vite builds. A live browser/camera/database end-to-end run still requires a configured staging database, deployed HTTPS web/API URLs, and test accounts; it must be completed in that environment.
