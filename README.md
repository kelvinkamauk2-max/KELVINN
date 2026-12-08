# Daily Research & Article Kit

Autonomous research-to-article pipeline for a journalism website. Each morning it
picks a topic from your beat list, searches the web, gathers readable sources,
writes a sourced article under your byline (Kelvin Kamau), fact-checks the
numbers, saves it as Markdown, and can publish it as a website post.

Everything is Python standard library — no `pip install` needed.

## What is inside

| Path | What it does |
|---|---|
| `auto_writer.py` | Picks topic + angle, gathers sources, writes the article |
| `research_agent.py` | Search, fetching, extraction, briefings (shared engine) |
| `publish_article.py` | Converts the newest article into a website post with front matter |
| `topics.txt` | Your beat list — edit to change what gets written about |
| `author.txt` | Byline name |
| `prompts/` | Writer and fact-checker instructions |
| `articles/` | Raw generated articles (with drafting notes) |
| `factcheck/` | JSON fact-check logs |
| `portfolio/` | Three finished portfolio samples |
| `_posts/` | Website-ready posts (Jekyll / GitHub Pages format) |
| `.github/workflows/daily-article.yml` | Runs the whole pipeline daily in the cloud |
| `Run-Scheduled.bat` etc. | Optional Windows scheduled task (local runs) |

## Upload to GitHub

1. On github.com open your journalism website repository (or create a new one).
2. Click **Add file → Upload files**.
3. Drag in the **contents of this folder** (not the zip itself): `auto_writer.py`,
   `.github/`, `prompts/`, `topics.txt`, etc. Folders such as `.github` are
   needed for the cloud automation.
4. Click **Commit changes**.
5. Enable automation: repo **Settings → Actions → General → Workflow permissions**
   → select **Read and write permissions** → Save.
6. Open the **Actions** tab → **Daily journalism article** → **Run workflow** to
   test it once.

Every day at 05:00 UTC (08:00 Nairobi) GitHub will generate one article and commit:

- `articles/YYYY-MM-DD-topic.md` — the draft (with drafting notes)
- `_posts/YYYY-MM-DD-topic.md` — the publish-ready post for your site
- `factcheck/YYYY-MM-DD-topic.json` — the fact-check log

### Option A — standalone repo
Upload this folder as its own repository. Your website can pull `_posts/` when
you are ready, or you copy the files across. Nothing in the site repo changes.

### Option B — inside your website repo
Upload this folder as a subfolder, e.g. `research-kit/`. Then two tweaks:

- Move (or copy) `.github/workflows/daily-article.yml` to the **root**
  `.github/workflows/` of the site repo and add `working-directory: research-kit`
  to the two `run:` steps, with `--site-dir "$GITHUB_WORKSPACE"` for the publish step.
- Locally, publish into the site with `python publish_article.py --site-dir ..`.

## Run it on your PC (no GitHub needed)

- `Run-Auto-Articles.bat` — write one article now
- `Run-Research.bat` — ask a research question
- `Run-Questions.bat` — run the prompts in `questions.txt`
- `Setup-Daily-Task.bat` — install the 8:00 AM Windows task
  (toast notification + auto-open of the new article)

## Optional API keys

Without keys the kit still runs using extractive summarization. For written,
claim-level fact-checked articles, copy `.env.example` to `.env` and add:

- `OPENAI_API_KEY` (and optionally `OPENAI_BASE_URL`, `OPENAI_MODEL`)
- `SERPER_API_KEY` for more reliable search

On GitHub put the same values in **Settings → Secrets and variables → Actions**
as repository secrets. Never commit `.env` — it is already in `.gitignore`.

## Before you publish

Articles are drafts. The automated fact-check flags numbers; always read the
piece and spot-check claims against the linked **Sources** section first.