# Worked example: a bank account held elsewhere

Most of what a family loses is not on a blockchain. This page follows one such valuable through Balcon, using the real testnet run that handed it over (run 12 in `docs/testnet-run.md`) and the exact text Balcon gives the heir. The bank note below is a fake example written for this page (the run itself used a shorter demo note); the transactions are the run's own, and the plan and drafts are the exact output of Balcon's code (`templatePlan`, `templatePaperwork` and `fill` in `services/backend/src`) for this note.

## The situation

The owner keeps savings at a bank in another country. Nobody else in the family knows which bank, which branch, or where the paperwork is. Without that, an heir may never find the account, or spends months asking banks one by one.

## What the owner did (once, in a few minutes)

1. Added the valuable as **held elsewhere**. The contract holds no money for it; it holds the heir's commitment and the hash of the sealed note.
2. Wrote a note, sealed in the browser before it left the device:

   > Fake demo note: my savings account at Example Bank, Lisbon branch, account in my name only. The bank's letter with the account number is in the blue folder in the desk. Ask for the team that handles accounts of customers who can no longer act.

3. Named the heir by the document number on their Concordium identity. Balcon stores only a salted commitment to it, so the contract does not show who the heir is.
4. Kept checking in with one tap.

## What happened when the check-ins stopped (run 12, 9 Dec 2026, testnet contract 13334)

| Time (UTC) | What happened | Transaction |
| --- | --- | --- |
| 12:06:34 | The heir asked to claim from the Concordium Wallet app on a phone; Balcon anchored the proof request | `b8d8a86dc25155f920ed27d88aa45b1495c5fb01eef37a10fe7e9661ef034dd9` |
| 12:06:56 | The heir's identity proof matched the commitment; the audit record was anchored | `86ddb3137ff9879e1910e41ac8b45ea2be80d558a2fa802eada670fdb941c314` |
| 12:07:02 | The claim was attested on the contract | `f1e2d87aa303a594bc3f24dae736178c2fec025aff87949698abbd62bfb0dd62` |
| 12:09:20 | After the waiting period, Balcon's agent released it; the contract records the handover | `18ced11e36ca3448a1dd0699c52d5e682ca6ab7bb18b003694575eb90c0bff33` |

Had the owner checked in at any point before 12:09:20, the claim would have been cancelled.

## What the heir receives

Once released, the heir's browser opens the note and a handover plan. Below is the plan Balcon's fixed template produces for this valuable, with the note and the release transaction filled in on Balcon's server. In normal use the model words the plan from the kind of valuable only (never the note, names or accounts), and the same values are filled in the same way.

**Handover plan**

1. Read the owner's note to you: “Fake demo note: my savings account at Example Bank, Lisbon branch, account in my name only. The bank's letter with the account number is in the blue folder in the desk. Ask for the team that handles accounts of customers who can no longer act.”
2. Identify who holds Valuable 2 of 2 today, using the note where it says so.
3. Gather your identity document and this handover record, including transaction 18ced11e36ca3448a1dd0699c52d5e682ca6ab7bb18b003694575eb90c0bff33.
4. Contact the holder, send the letter below, and ask what else they need from you.

**Letter draft: Request to collect an inherited valuable**

```text
To [name of the person or institution holding it]:

I am [your full name], the named heir of Valuable 2 of 2. Balcon confirmed my identity with Concordium ID and recorded the handover on the Concordium blockchain in transaction 18ced11e36ca3448a1dd0699c52d5e682ca6ab7bb18b003694575eb90c0bff33.

Please tell me what you need from me to collect it.

[your full name]
[your contact details]
```

**Paperwork drafts**, one per document an heir usually needs for a valuable held elsewhere:

*Request to collect an inherited valuable* (`custodian-letter`)

```text
To [name of the bank, custodian or institution]:

I am the named heir of Valuable 2 of 2, which I understand you hold: [what it is, as the owner's note describes it]. Balcon confirmed my identity with Concordium ID and recorded the handover on the Concordium blockchain in transaction 18ced11e36ca3448a1dd0699c52d5e682ca6ab7bb18b003694575eb90c0bff33.

Please tell me which documents you need from me to hand it over, and how to arrange it.

[your full name]
[your contact details]
```

*About the key you hold* (`key-holder-note`)

```text
Dear [name of the person holding the key, code or papers],

I am the named heir of Valuable 2 of 2. Balcon confirmed my identity and recorded the handover on the Concordium blockchain in transaction 18ced11e36ca3448a1dd0699c52d5e682ca6ab7bb18b003694575eb90c0bff33. I understand you hold [the key, code or papers] for it.

Could we arrange a time to meet so I can collect it? I am happy to show my identity document.

[your full name]
[your contact details]
```

*Notice of a completed handover* (`completion-notice`)

```text
To [name of the person or office]:

This is to record that I, the named heir, have received Valuable 2 of 2: [what it is]. Balcon confirmed my identity with Concordium ID and recorded the handover on the Concordium blockchain in transaction 18ced11e36ca3448a1dd0699c52d5e682ca6ab7bb18b003694575eb90c0bff33. I collected it on [date] from [who held it].

[your full name]
[your contact details]
```

The heir can also ask general questions about collecting this kind of valuable, such as "What if the holder asks for a court document?". The assistant never sees the note, names or accounts.

## What Balcon changes, and what it does not

- **Changes:** the heir learns which bank, which branch and where the account letter is, only after the owner stopped checking in, and only after proving with their own Concordium identity that they are the person the owner named. They arrive at the bank with a letter and a public record of the handover (`18ced11e…`) that anyone can check on testnet.
- **Does not change:** the bank's own process. The bank will still ask for its usual documents (a death certificate or a court document where the law requires one). Balcon makes sure the right person knows where to go and has what they need to start; it does not replace probate.

See also: `docs/go-live.md`, "Valuables outside the contract".
