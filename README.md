# talk-tree

A side pane for [Claude Code](https://claude.com/claude-code) that shows your conversation as a decision tree, so you always see where the discussion stands.

![Example of a talk tree](docs/example.svg)

Long planning conversations are hard to keep in your head: what was decided, what was ruled out, which question is still open? talk-tree draws that beside the chat while you talk.

- **Follows along.** The tree grows with every message. There is nothing to fill in.
- **Your decisions stay yours.** Only your own words choose or rule out an option. A recommendation by Claude does not.
- **Try an option on the side.** Explore it in a forked session and bring back one sentence.
- **Finds the way back.** When the conversation drifts, one press returns to the main line.
- **Three languages.** Chinese, English and German.

## Install

You need Claude Code. talk-tree was built and tested with version 2.1.354. There is nothing to build and no dependency to install.

Clone the repository:

```bash
git clone https://github.com/daodreamer/talk-tree.git
```

**Try it once** in a terminal, without changing any settings:

```bash
claude --plugin-dir /path/to/talk-tree
```

**Use it in every session:** add the folder to `~/.claude/settings.json` and restart Claude Code. On Windows, write the path with forward slashes, such as `C:/path/to/talk-tree`.

```json
{
  "env": {
    "CLAUDE_CODE_PLUGIN_DIRS": "/path/to/talk-tree"
  }
}
```

To update, run `git pull` in the folder and restart Claude Code. To remove talk-tree, delete the setting and the folder.

## Use

Type `/tree`. The pane opens, reads the conversation so far and then follows it.

### Read the tree

Read it from top to bottom: the main questions form the trunk on the left. The options for each question branch to the right. In a terminal, the pane shows the tree as text instead of a picture.

| Look | Meaning |
|---|---|
| Orange line and frame | What is being discussed now |
| Green with a check mark | You chose it |
| Grey and struck out | You ruled it out |
| Yellow, dashed line | Parked or off topic |
| ⑂ and teal text | You tried it in a fork, with the conclusion |
| Red dashed frame | The tree may be wrong here, you decide |

### Buttons

| Button | What it does |
|---|---|
| Pause / Follow | Stops or resumes the updates |
| Tidy up | Checks the tree against the conversation |
| Try in a fork | Opens a separate session to try an option |
| Zoom out / Zoom in / Fit | Changes the size |
| Language buttons | Show the tree in Chinese, English or German |

**Tidy up** keeps the tree you have. It only adds what is missing and never changes what you chose or ruled out. If something looks clearly wrong, it shows you the suspected mistake together with the passage from the conversation, one at a time. You pick *Fix it* or *Leave it*.

**Languages:** the tree is written in the language you write in. Another language is only made when you first ask for it. After that, switching is instant.

### Try an option in a fork

Not sure about an option? Try it in a separate session, a *fork*, without filling up the main conversation.

1. Press the option next to *Try in a fork*. A copy of the conversation opens as its own session. The option in the main tree says *being tried in another session*.
2. Discuss the option in the fork for as long as you like.
3. Press *Bring back the conclusion* in the fork.

![Trying an option in a fork, in three steps](docs/fork.svg)

The conclusion is one sentence. It appears **in the main tree**, inside the box of the option, marked with ⑂, usually within a few seconds. It does not appear as a chat message, but Claude gets it with your next message in the main conversation. You can go on in the fork and press *Update the conclusion* later.

- Trying an option does not choose it. You decide in the main conversation.
- If the fork does not open by itself, the pane shows a command that opens it. This can take up to a minute.
- The fork works in the same folder. Files you change there also change for the main conversation.

### Back to the main line

When the conversation drifts off topic, the pane says where the main line stopped.

![A side topic, and the way back to the main line](docs/main-line.svg)

| Button | What it does |
|---|---|
| Back to the main line | Sends a message for you, so Claude continues where the main line stopped |
| This is the main line | Moves the topic onto the trunk, if it was no side topic after all |

*Both pictures are drawn from a real test conversation. The trees are shortened, and the buttons look slightly different in the app.*

## Good to know

- **It changes how Claude answers.** While the tree follows, every message you send carries a short rule for Claude: conclusion first, keep it short, ask one question at a time, stay on the main line. *Pause* turns the rule off. Slash commands never carry it.
- **Usage:** the updates run on Claude Haiku through your own Claude account, about two small calls per turn while following. A fork is a session of its own and uses your account like any other.
- **Privacy:** Haiku reads the same conversation Claude Code already sends to Claude. Nothing goes to any other service. The tree is saved in the session's transcript on your computer, the trials in Claude Code's plugin store there. The tree comes back when you resume the session.
- **Not a guarantee:** Haiku can misread a conversation, and the answer rule is a request that Claude may not always follow.
- In an empty conversation the pane starts in Chinese and switches to your language with the first messages.

## Contributing

Bug reports and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains the layout, the checks and the rules. User-visible changes are listed in the [changelog](CHANGELOG.md).

## License

[MIT](LICENSE)

talk-tree is an independent project and is not affiliated with Anthropic.
