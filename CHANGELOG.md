# Changelog

All notable changes to talk-tree are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- `/tree` opens a pane that follows the conversation as a decision tree, with the main questions as a vertical trunk and the options as branches.
- *Tidy up* checks the tree against the conversation, adds what is missing, keeps decisions, and proposes fixes with a quote as proof.
- The tree is written in the user's language and can be shown in Chinese, English or German on demand.
- An option can be tried in a forked session. Only a one-sentence conclusion comes back to the main tree, in the language of the tree.
- The pane shows when the conversation is off topic, and one press returns to the main line.
- An answer rule goes with each message while the tree follows: conclusion first, short, one question at a time.

### Fixed

- A conclusion updated in the fork appears in the main tree by itself, also after the main session was reopened. Before, it showed only after the next message there.
