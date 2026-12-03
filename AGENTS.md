<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Keep AI Gateway prompts and provider calls in server-only `*.server.ts` modules, with authenticated `*.functions.ts` wrappers; this keeps credentials and prompts out of browser code.
- Keep Question Master at `/questions` and Question Bank at `/question-bank`; they are focused views over the same shared question data and use the same permission module to avoid duplicate records and access drift.
