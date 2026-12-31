# Customer profitability and trial balance (SAPUI5 / Fiori)

The app opens with **Customer profitability** (CDS view `ZC_CustomerProfit`). Use the buttons at the top to switch to **Trial balance** (`ZC_TrialBalance`).
Which G/L accounts are sales, discount and cost, and the limit to 5-series customers, are set in the CDS view `ZI_CustomerProfit`, not in the app.

A Fiori app for the custom OData V2 service `ZUI_TRIALBALANCE_O2` (package `ZFI_TRIAL_BALANCE`), with drill-down in any order.
It needs Node.js 20.11 or later.

## Run it in Visual Studio Code

1. **File > Open Folder** and choose this folder.
2. Open a terminal (**Terminal > New Terminal**) and run `npm install` once.
3. Press **F5** and choose **Trial balance: sample data**. The browser opens by itself. You can also type `npm run sample`.

## Connect to SAP

1. Change the communication user's password if it was ever sent in a chat or an email.
2. Copy `.env.example` to `.env` and fill in `SAP_USER` and `SAP_PASSWORD`. Git ignores this file.
3. Run `npm run metadata`. It lists the SAP field names the app will use.
4. If a name is wrong or unclear, write the right one in `webapp/config.json`. Then set `"confirmed": true` there.
5. Press F5 and choose **Trial balance: SAP (.env)**, or run `npm start`.

Compare one month and one company code with SAP's own Trial Balance app before you rely on the figures.

## Where things are

| Path | Content |
|---|---|
| `webapp/view`, `webapp/controller` | The Fiori screen |
| `webapp/model` | SAP requests, field mapping, totals, checks, Excel |
| `webapp/config.json` | Company codes, ledger, fiscal year start (April is assumed), field names, notes shown under Checks |
| `server/` | Local development only: reads SAP with the user from `.env`, or gives sample data. Not deployed |

Commands: `npm test` runs the tests, `npm run build` creates `dist/`.

## SAP Business Application Studio

Clone the repository, run `npm install`, create `.env`, then `npm start`. Keep the preview port private.

## Deploy to the Fiori launchpad

The deployed app calls `/sap/opu/odata/sap/ZUI_TRIALBALANCE_O2/` in the system it runs in, as the signed-in user.
It contains no URL, user or password, so the same build works in every system. `.env` and `server/` are not deployed.

1. Enter the transport number in `ui5-deploy.yaml`.
2. Run `npm run deploy-test`. It signs in through the browser and checks the deployment without changing anything.
3. Run `npm run deploy`. It uploads the app to the development system.
4. In ADT, create the IAM app and business catalog for the tile, and add the service. The intent is `TrialBalance-display`.
5. Release the transport. In QAS and PRD, assign the catalog to a business role.
6. Test with a normal end user, not only with a developer or administrator.
