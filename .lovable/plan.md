# Question Bank section

## Goal
Make the existing shared question collection available as the clearly named **Question Bank** section, where authorized users can upload questions and filter by class and exam type.

## Work
- Rename the current Question Master navigation and page labels to Question Bank.
- Keep using the existing shared question records, import workflow, and Class / Exam Type filters; avoid creating a duplicate store or duplicate page.
- Update the permission label and page metadata so the new section name is consistent, without changing permission enforcement.

## Technical details
- Reuse the current `/questions` page and existing `question_bank` APIs and schema.
- No database migration is needed; import and filter behavior already exist.
