# BreakCheck demo

## One minute without signing in

Open [the public sandbox](https://breakcheck.netlify.app/try) and let the API
wake up before presenting. Use the two fictional apps in the example.

| Time | Show and say |
| --- | --- |
| 0–10 s | “The Users API is replacing id with userId. Which app needs a change?” |
| 10–20 s | Select **Load sample**. The removal breaks the contract. The impact map points to Mobile. |
| 20–35 s | Select **Run client tests**. Mobile 1 goes from pass to fail. Mobile 2 needs userId and Admin passes both times. |
| 35–50 s | Choose **Serve both fields**. All three pass on the transition. Removing id still breaks Mobile 1. |
| 50–60 s | Choose **Replace id** to reproduce the failure, then **Reset client tests** to clear the simulation. |

The simulation runs [fixed offline assertions](REPLAY.md) in the browser.
Try the page with a new visitor before showing these steps. Record where they
hesitate and whether they can explain the failure and the transition without hints.

For a longer demo, open **Preview a migration**. Confirm the rename, then
retire Mobile 1 in the simulation. The contract still breaks even when the
known blocker is gone. Explain the unknown coverage before proposing removal.
Use the saved dashboard walkthrough below to see real project controls.


## Hosted walkthrough

Open [the demo](https://breakcheck.netlify.app/demo) in a signed-out tab.
Save the generated login privately before clicking **Sign in as demo**.
Each visitor gets a separate account with a saved report. Scroll to **1.0.0 to
2.0.0** and expand **Matched usage** to see why Mobile App depends on `id`.
To return, use [Sign in](https://breakcheck.netlify.app/login) with the saved
details, open **Users API → Compare**, then select **1.0.0 to 2.0.0**.
Use **Account settings** to delete your demo account when finished.

## Before presenting locally

Follow the [Quick start](../README.md#quick-start) and [load the sample project](DEVELOPMENT.md#4-prepare-the-demo).
Sign in, open the printed project, choose **Compare**, and select
**1.0.0 to 2.0.0** from comparison history. Keep the setup
terminal open with the CI rejection summary. The sample files are
[`users-v1.json`](../samples/users-v1.json) and
[`users-v2.json`](../samples/users-v2.json).

If preparing the same scenario manually: upload v1, mark it with **Use as CI baseline**, register Mobile App with
owner Alex Chen and response field `id` on `GET /users/{id}`, then upload v2.
The picker uses the latest uploaded spec, so register `id` before uploading v2.

## Presenter timeline

| Time | Show | Say |
| --- | --- | --- |
| 0:00–0:20 | Open **Versions** | “An API change can look harmless to the API team but break a client. BreakCheck combines spec changes with registered client usage.” |
| 0:20–0:40 | The two sample files | “Version 1 returns `id`. Version 2 renames it to `userId`. The endpoint and `name` field stay the same.” |
| 0:40–1:00 | Open **Clients**, then **⋯** beside Mobile App and **Edit** | “Mobile App reads response field `id`. Alex owns it. The registry keeps this old field even though the latest spec removed it.” Cancel the edit without changing anything. |
| 1:00–1:25 | Open **Compare**, choose From 1.0.0 and To 2.0.0, then **Compare versions** | “Removing `id` is breaking. Adding `userId` is safe. BreakCheck flags Mobile App and gives us its owner and contact.” Expand matched usage. |
| 1:25–1:45 | Saved history and setup terminal | “Reports are saved snapshots. The same engine runs in CI without saving the incoming spec. This affected breaking change produces exit code 1.” Point to the temporary key's revocation message. |
| 1:45–2:00 | Return to the report | “With the GitHub check configured as required, this failure blocks merging. The important limit is registry freshness: unregistered usage can hide impact, so no matched apps does not prove safety.” |

Do not claim GitHub merge blocking is active until the deployed service, secret,
and required branch check have been configured and tested. The terminal demo
verifies the real CI script's exit code against the API; it is not a hosted
GitHub Actions run.

## Expected result

- One breaking response-field removal: `id`.
- One safe response-field addition: `userId`.
- One affected client: Mobile App, owned by Alex Chen (`alex@example.test`).
- The setup command succeeds after observing the CI check's expected exit 1.
- The temporary key is revoked and the incoming CI spec is not saved.

![Actual rename impact report](screenshots/rename-impact.png)
