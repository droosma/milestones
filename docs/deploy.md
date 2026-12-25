# Milestones: put the site online

This guide takes you, the owner of the repository, from no accounts to a running
site. It assumes that you have never used Cloudflare. Do the steps in order. Each
step ends with a check.

You need:

- the GitHub repository, with you as its owner. It must be public, or your GitHub
  plan must support
  [environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
  for a private repository,
- an email address that you can read,
- a Google account, and for step 6 a second one,
- two phones.

The names of buttons and menus below come from the Cloudflare, Google and GitHub
documentation. These screens change. When a screen differs, follow the linked
page.

## Keep the secrets secret

You will handle four values: a Cloudflare API token, a Cloudflare account id, a
Google client id and a Google client secret. Put them only in the GitHub
environment of [step 4](#4-give-github-the-four-secrets). Never send one to
anyone: not by mail or chat, not in an issue or a pull request, not to a helper
or an AI assistant. Nobody needs them to help you. Never put one in a file of
the repository: if the repository is public, anyone can read it.

If the API token or the client secret leaks, make a new one (step 2 or 3.3),
replace it in GitHub, deploy again and delete the old one. The account id and the
client id are not passwords: one of them alone gives no access, and you need to
do nothing.

## 1. Create the Cloudflare account and choose the address

1. Open <https://dash.cloudflare.com/sign-up>, enter **Email** and **Password**
   and press **Create Account**. The free plan is enough; you need no domain and
   no payment card for this guide. See
   [Create an account](https://developers.cloudflare.com/fundamentals/account/create-account/).
2. Cloudflare sends you a mail. Open the link in it; look in Spam if it is not
   there. See
   [Verify your email address](https://developers.cloudflare.com/fundamentals/user-profiles/verify-email-address/).
3. In the dashboard, open **Workers & Pages**. The page shows **Your subdomain**,
   which ends in `.workers.dev`. Press **Change** next to it and choose a name.
   If Cloudflare asks you for a name when you first open the page, enter it
   there. See
   [workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/).
4. Rename your account. Cloudflare calls a new account
   `<your email address>'s Account`, and a failed deploy can print that name in
   the log, which anyone can read when the repository is public. Open
   [Configurations](https://dash.cloudflare.com/?to=/:account/configurations),
   select **Change Name** for **Account Name**, enter a name without your email
   address and select **Save**. See
   [Account name](https://developers.cloudflare.com/fundamentals/account/create-account/).

Your site will be at `https://milestones.<your-name>.workers.dev`. Write this
address down. The rest of the guide calls it `<site>`.

**Check:** **Workers & Pages** shows your name under **Your subdomain**, and
**Configurations** shows an account name without your email address.

## 2. Create the API token and find the account id

The token lets GitHub deploy to your account. It needs two rights and no more:

| Right               | Used for                                          |
| ------------------- | ------------------------------------------------- |
| **Workers Scripts** | **Edit**: upload the site, the server and secrets |
| **D1**              | **Edit**: create the database and change it       |

1. Open
   [Account API tokens](https://dash.cloudflare.com/?to=/:account/settings/api-tokens)
   (**Manage account** > **Account API tokens**) and press **Create token**.
2. Give it a name, for example `github-deploy`.
3. Under **Policies**, choose **Start from scratch**, then an account policy for
   your account. Do not use a template: it grants more than the deploy needs.
4. Set **Workers Scripts** to **Edit** and **D1** to **Edit**. Add nothing else.
5. Press **Continue to summary**. The summary lists the two rights and your one
   account. Press **Create token**.
6. The token is shown once. Keep this browser tab open, and do not leave its
   page, until you have pasted the token in
   [step 4](#4-give-github-the-four-secrets). Until then, do everything else in
   new tabs. If you lose the token, create another.

See
[Create an API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/)
and the
[list of rights](https://developers.cloudflare.com/fundamentals/api/reference/permissions/).

For the account id, open **Workers & Pages** in a new tab. Under
**Account Details**, press the copy button next to **Account ID**. See
[Find account IDs](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/).

**Check:** open
[Account API tokens](https://dash.cloudflare.com/?to=/:account/settings/api-tokens)
in a new tab: the token is in the list, with two rights. The account id is 32
letters and digits. The first deploy proves that the token works.

## 3. Set up Google sign-in

### 3.1 Create the project

1. In a new tab, so that the page with the token stays open, open
   <https://console.cloud.google.com/projectcreate> and sign in with your
   Google account.
2. Enter a **Project Name**, for example `Milestones`, and press **Create**. You
   need no billing account. See
   [Create a project](https://developers.google.com/workspace/guides/create-project).
3. Select the new project in the bar at the top of the console. The next screens
   act on the selected project.

**Check:** the bar at the top shows your project.

### 3.2 Fill in the consent screen

The consent screen is what players see when Google asks whether they want to sign
in.

1. Open [Google Auth platform](https://console.cloud.google.com/auth/overview).
   It says that it is not configured yet. Press **Get Started**.
2. **App Information:** enter the **App name** `Milestones` and your address as
   **User support email**. Press **Next**.
3. **Audience:** choose **External**, so that anyone with a Google account can
   sign in. Press **Next**.
4. **Contact Information:** enter your address. Press **Next**.
5. **Finish:** accept the user data policy, then press **Continue** and
   **Create**.

See
[Configure the consent screen](https://developers.google.com/workspace/guides/configure-oauth-consent).

Then open **Branding** and enter:

| Field                           | Value                     |
| ------------------------------- | ------------------------- |
| Authorized domain               | `<your-name>.workers.dev` |
| Application home page           | `<site>/`                 |
| Application privacy policy link | `<site>/privacy.html`     |

Press **Save**. Both pages work after the first deploy. Google says that
[these links are required](https://support.google.com/cloud/answer/15549049) for
an external app in production. Do not upload a logo: showing one needs a review
by Google.

Then open **Data Access**, press **Add or Remove Scopes**, select `openid` and
`.../auth/userinfo.profile` (`profile`), and save. Add no other scope: the site
asks for these two, and they need no review by Google.

Then open **Audience** and press **Publish app**, and confirm. See
[Manage the audience](https://support.google.com/cloud/answer/15549945).

**Check:** **Audience** shows the user type **External** and the publishing
status **In production**. **Data Access** lists no sensitive and no restricted
scope.

### 3.3 Create the OAuth client

1. Open [Clients](https://console.cloud.google.com/auth/clients) and press
   **Create client**.
2. **Application type:** **Web application**. Give it a name, for example
   `Milestones site`.
3. Under **Authorized redirect URIs**, add exactly this, with your own name:

   ```text
   https://milestones.<your-name>.workers.dev/api/auth/google/callback
   ```

   `https`, no slash at the end, and no other difference: Google compares it
   letter by letter. Leave **Authorized JavaScript origins** empty.

4. Press **Create**. Google shows the **Client ID** and the **Client secret**.
   The secret is shown only now, so keep this window and its tab open until you
   have pasted both in [step 4](#4-give-github-the-four-secrets). If you lose the
   secret, add a new one on the page of the client.

A change to a client can take from 5 minutes to some hours to work. See
[Manage OAuth clients](https://support.google.com/cloud/answer/15549257).

**Check:** open [Clients](https://console.cloud.google.com/auth/clients) in a
new tab: the client is in the list, and its page shows your redirect URI.

## 4. Give GitHub the four secrets

1. In a new tab, open the repository on GitHub, then **Settings** >
   **Environments** and press **New environment**. Name it `production` and
   press **Configure environment**.
2. At **Deployment branches and tags**, choose **Selected branches and tags**.
   Press **Add deployment branch or tag rule**, keep **Branch** as the ref type,
   enter `main` and press **Add rule**. Only `main` can then read the secrets.
3. Under **Environment secrets**, press **Add environment secret** four times,
   with these names and your values:

   | Name                    | Value from |
   | ----------------------- | ---------- |
   | `CLOUDFLARE_API_TOKEN`  | step 2     |
   | `CLOUDFLARE_ACCOUNT_ID` | step 2     |
   | `GOOGLE_CLIENT_ID`      | step 3.3   |
   | `GOOGLE_CLIENT_SECRET`  | step 3.3   |

Use environment secrets, not repository secrets. See
[Manage environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments).

**Check:** the page of `production` lists the branch `main` and the four names.
GitHub never shows a value again.

## 5. Press "Run workflow"

1. Open the **Actions** tab, choose **Deploy** on the left and press
   **Run workflow**. Keep the branch `main` and press the green
   **Run workflow**. See
   [Manually running a workflow](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow).
2. A new run appears; reload the page if it does not. Open it, then open the job
   **deploy**. It runs these steps, among others:

   | Step                           | Does                                                |
   | ------------------------------ | --------------------------------------------------- |
   | Check the secrets              | stops when one of the four is missing               |
   | `npm run lint` and the next    | checks, tests and builds the code                   |
   | Write the deploy configuration | creates the database `milestones` the first time    |
   | Apply the database migrations  | brings the tables of the database up to date        |
   | Deploy                         | uploads the site, the server and the Google secrets |
   | Check the site                 | runs the [smoke test](server.md#smoke-test) on it   |

**Check:** the run has a green mark. **Check the site** shows eight lines that
start with `ok`. The log of **Deploy** shows the address of the site; it must be
`<site>`. Open `<site>/api/health`: it shows `"ok":true`.

A new `workers.dev` name can take a few minutes to answer. If only
**Check the site** fails on the first deploy, wait and run the workflow again.

## 6. Test on two phones

Use two Google accounts, one on each phone. One account on both phones is one
player and cannot play against itself. Open the links in Chrome or Safari, not in
the browser inside a chat or mail app: Google refuses to sign in there.

1. On the first phone, open `<site>`. Press **Continue with Google**, choose the
   account and confirm your name.
2. Open Stats, press the **Privacy** link at the bottom and check that the page
   opens.
3. Go to Home, pick a mode and press **Play with friends**. Copy the link of the
   waiting screen.
4. Send the link to the second phone. Open it there and sign in with the other
   account.
5. Play some turns on both phones.

**Check:** the sign-in screen offers no **Play as Ana**. Each phone shows its own
hand, a move on one phone appears on the other, and neither shows a warning from
Google that the app is not verified.

| What you see                            | Look at                                                |
| --------------------------------------- | ------------------------------------------------------ |
| Google says `redirect_uri_mismatch`     | the redirect URI in step 3.3; a change takes some time |
| Google says that access is blocked      | **Publish app** and **External** in step 3.2           |
| The site says that sign-in did not work | the client id and secret in step 4; then deploy again  |
| The second phone says the game is gone  | a game that is not started is deleted after 10 minutes |

## 7. Put it on the home screen

On Android, open `<site>` in Chrome, open Stats and press
**Install on this phone**. On an iPhone, open it in Safari, press **Share**,
then **Add to Home Screen**. Open Milestones from the home screen and sign in
with Google.

**Check:** Milestones opens without the browser bars, and after the sign-in you
are still in it.

## Notifications (optional)

With three values of your own, players can turn on notifications of invites,
rematch requests and friend requests. Without them the site works as before and
offers none.

1. On your own machine, in the repository, run
   `node apps/server/scripts/vapid-keys.mjs`. It prints a new key pair and
   stores it nowhere.
2. In the environment `production` of [step 4](#4-give-github-the-four-secrets),
   add the **secret** `VAPID_PRIVATE_KEY` with the private key. It is a secret
   like the others: never put it anywhere else.
3. In the same environment, add two **variables**: `VAPID_PUBLIC_KEY` with the
   public key, and `VAPID_CONTACT` with an address where a push service can
   reach you, as `mailto:you@example.com` or an `https://` page. Then
   [run the workflow](#5-press-run-workflow).

**Check:** open `<site>/api/push`: it shows your public key, not `null`.

A new key pair ends every subscription: players turn notifications on again. To
stop offering them, delete the two variables and deploy.

## Update the site

A merge to `main` changes nothing online. When you want the new version, do
[step 5](#5-press-run-workflow) again. Running games go on: the players
reconnect. An installed app is updated the same way: players get the new version
the next time they open or reload it.

To replace a secret, change it in the environment `production` and run the
workflow.

A player who opens the site in the minute after a deploy can see the loading
screen a little longer: the page reloads by itself until the new files are
there. If it still cannot, it says "Milestones was just updated. Tap to try
again". See [web/sign-in.md](web/sign-in.md#a-page-that-loads-during-a-deploy).

## When a deploy fails

Open the failed run, the job **deploy**, and the first step with a red mark.

| Failed step                    | What to do                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------ |
| The job did not start          | run it from `main`, and check the branch rule of step 4                                          |
| Check the secrets              | add the secret that the error names to `production`                                              |
| lint, typecheck, test or build | the code is wrong, not your setup: report it in an issue                                         |
| Write the deploy configuration | usually the token or the account id: see step 2                                                  |
| Apply the database migrations  | the same; otherwise report it in an issue                                                        |
| Deploy                         | read the error. An authentication error means the token or the account id                        |
| Check the site                 | each line with `FAIL` says what is wrong. Wait some minutes and run again; then report the lines |

Where the old version stays:

- A failure before **Deploy** leaves the site as it was. Migrations that were
  already applied stay.
- A failure in **Check the site** means that the new version **is** online. If it
  is broken, [go back](#go-back-to-an-older-version).

The logs of the run hold no secret. If the repository is public, anyone can read
them, and you can link to a run in an issue.

## Read server errors

Cloudflare stores **no** log and no trace of the server: the `[observability]`
tables in `apps/server/wrangler.toml` turn
[Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)
and traces off. Workers Logs can keep a player's IP address in request headers
such as `cf-connecting-ip`, and the privacy page says that the address is not
stored. Cloudflare documents no setting that removes that header, and does not
say that a stored error is free of it. So you cannot look up an error later.
Do not turn logs on in the dashboard: the next deploy turns them off again, and
until then the privacy page may not be true.

You can watch errors while they happen.
[Real-time logs](https://developers.cloudflare.com/workers/observability/logs/real-time-logs/)
are not stored:

1. In the Cloudflare dashboard, open **Workers & Pages** > `milestones` >
   **Logs**, and select **Live**.
2. Do again what failed. Only what happens while the view is open shows.

An error from a game in progress may show only after the player's connection
closes. With much traffic, Cloudflare leaves some messages out and shows a
warning. A live entry can contain a player's IP address: do not save it, and do
not copy it into an issue.

## Go back to an older version

Pick one way. None of them undoes a change to the database: the migrations are
made to work with the version before them.

- **Revert the change (lasts).** On the merged pull request that broke the site,
  press **Revert**, merge the new pull request and
  [deploy](#5-press-run-workflow). See
  [Reverting a pull request](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/reverting-a-pull-request).
  First look at the **Files changed** tab of the old pull request. If it adds a
  file in `apps/server/migrations/`, do not press **Revert**: the revert would
  delete that file. Use the Cloudflare rollback, report the fault in an issue and
  do not run **Deploy** until a fix is merged.
- **Cloudflare rollback (fastest).** In **Workers & Pages** > `milestones` >
  **Deployments**, open the three dots of the good version and press
  **Rollback**. It is not possible across a change of the Durable Object classes.
  The next deploy from `main` brings the broken code back unless you have
  reverted it. See
  [Rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/).
- **Re-run an old deploy.** Open a good run of **Deploy** and press
  **Re-run jobs** > **Re-run all jobs**. It deploys the commit of that run.
  GitHub allows this for 30 days. See
  [Re-running workflows](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs).

## Free limits

The limits of the free plan when this guide was written. Daily limits reset at
00:00 UTC. Check the linked pages for the current numbers.

| What                                 | Free limit                                   |
| ------------------------------------ | -------------------------------------------- |
| Requests to the server (`/api/*`)    | 100,000 a day                                |
| Requests for the files of the app    | free, not counted                            |
| Processor time of one request        | 10 ms                                        |
| Durable Object (game) requests       | 100,000 a day                                |
| Durable Object duration              | 13,000 GB-s a day                            |
| Database and game storage, rows read | 5 million a day, each for D1 and the objects |
| Rows written                         | 100,000 a day, each for D1 and the objects   |
| D1 size                              | 500 MB a database, 5 GB an account           |
| Durable Object storage               | 5 GB                                         |

Past a daily limit, requests or database calls fail until the reset: players see
errors, and you get no bill. See the limits of
[Workers](https://developers.cloudflare.com/workers/platform/limits/),
[Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)
and [D1](https://developers.cloudflare.com/d1/platform/pricing/).
