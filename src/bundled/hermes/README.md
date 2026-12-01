# Hermes

Create agents that run Hermes Agent on your computer and answer you in Buzz. Each conversation continues its own Hermes session.

## Getting started

1. Install Hermes Agent and give it a provider key in a terminal: run `hermes auth add anthropic`, or put `ANTHROPIC_API_KEY` in `~/.hermes/.env`. Buzz uses that install and its settings. Hermes does not use Buzz's keys or Claude's sign-in.
2. Hermes is on unless you turned it off in **Settings** → **Plugins**. After you add a key, press **Refresh** in Hermes's setup dialog.
3. Choose **New agent** → **Create a new agent**, pick **Hermes** as the **Harness**, and choose its model.
4. Mention your agent in a conversation to give it work.
