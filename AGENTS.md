# talk-tree

A Claude Code mod that shows the conversation as a decision tree. Read [README.md](README.md) for what it does and [CONTRIBUTING.md](CONTRIBUTING.md) for the layout, the checks and the rules of this repository.

- Load the `plugin-authoring` skill before changing a hook. It has the API of the installed Claude Code version.
- Run `claude plugin validate .` and `claude plugin test .` after every change.
- Never let the model change what the user chose or ruled out during *Tidy up*. `hooks/revise.ts` enforces this in code.
- Do not push to `main`. Use a branch and a pull request.
