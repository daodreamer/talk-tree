# Contributing

talk-tree is a Claude Code mod: a plugin whose hooks are a TypeScript module that Claude Code loads directly. There is no build step and no dependency to install.

## Layout

| Path | Content |
|---|---|
| `.claude-plugin/plugin.json` | Plugin manifest |
| `hooks/hooks.json` | Names the hooks module |
| `hooks/register.tsx` | Event hooks, the pane and its buttons, all calls to Haiku |
| `hooks/follow.ts` | Prompt and answer format for following the conversation |
| `hooks/revise.ts` | *Tidy up*: what may be added, what is only proposed |
| `hooks/translate.ts` | The tree in another language |
| `hooks/trial.ts` | An option tried in a fork, and what comes back |
| `hooks/rules.ts` | The answer rule sent with each message |
| `hooks/tree.ts` | The tree and the operations that change it |
| `hooks/draw.ts` | Layout and SVG drawing |
| `hooks/words.ts` | All texts of the pane in Chinese, English and German |
| `types/index.d.ts` | Types of the saved state |
| `tests/` | Tests |

## Check a change

```bash
claude plugin validate .
claude plugin test .
```

Both must pass. Then load the folder with `claude --plugin-dir .` and try the change with `/tree`. A session loads the mod when it starts, so restart it after an edit.

## Rules

- Everything in the repository is in English. The only exceptions are the pane's translations in `hooks/words.ts` and test data that checks another language.
- A new text in the pane is added in all three languages.
- The model only names changes. Plain code decides which of them are allowed, and a test covers each limit.
- Changing the form of a saved value needs a new `shape` tag, or old sessions fail to load it.
- Commits follow [Conventional Commits](https://www.conventionalcommits.org/): `feat: add …`, `fix: …`, `docs: …`.
- Work on a branch and open a pull request against `main`.
- Add each user-visible change to `CHANGELOG.md`.

## Version

`plugin.json` has no `version` on purpose. Claude Code then uses the commit SHA, so every new commit counts as an update. The warning about it from `claude plugin validate` is expected.

## License

By contributing, you agree that your contribution is released under the [MIT License](LICENSE).
