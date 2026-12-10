# azSSDA · NSW Major Projects

A static web edition of the azSSDA project directory. Search by project name, application number or address, and filter by status, council or assessment type. Each result opens the project on the [NSW Planning Portal](https://www.planningportal.nsw.gov.au/major-projects/projects), which hosts the current application details and documents.

The directory uses public listing metadata. The uploaded Windows edition's OneDrive sync, local tracker, PDF downloads, scoring, contacts and Claude features require its desktop environment.

## Daily updates

GitHub Actions reads the complete portal listing once a day at 17:17 UTC, which is 3:17 am AEST or 4:17 am AEDT the next day in Sydney. GitHub may queue the run. The workflow commits the refreshed data to `docs/data/projects.json` and deploys `docs/` to GitHub Pages. If the crawl fails, the previously published snapshot stays online. The page shows when its data was captured.

## Run locally

Serve the saved snapshot with Python 3.10 or later.

```sh
python3 -m http.server 3000 --directory docs
```

Open [localhost:3000](http://localhost:3000). To refresh the snapshot yourself, run `python3 scripts/refresh.py` from the repository root. A full refresh makes about 1,100 sequential requests with at least one second between requests. Use `--max-pages 3 --output /tmp/azssda-preview.json` to exercise the crawler without changing the checked-in snapshot.

For another GitHub repository, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. Run **Refresh and deploy GitHub Pages** from the Actions tab to refresh on demand.
