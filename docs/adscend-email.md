# Draft email to Adscend Media — manual sending only

> **Status:** prepared for review and manual sending. This message has not been sent. No Adscend account, API call, callback, paid service, or traffic campaign has been initiated.

**To:** Adscend Media Publisher Partnerships / Account Management

**Subject:** Request for written confirmation — PixelPointTV Web eligibility, postback security, France and payout terms

---

Hello Adscend Media Partnerships Team,

The TAKECASH team is evaluating a possible integration of **PixelPointTV video as a standalone web placement**, with a focus on users in France. The concept may include a rewards experience, a leaderboard or contest by cycle, and potentially cash or cash-redeemable rewards. This is an exploratory assessment only: TAKECASH has not integrated Adscend, started sending traffic, or committed to a traffic volume.

Before we decide whether to proceed, could you please provide written answers and links to the current applicable documentation? Please distinguish PixelPointTV Web from the Offer Wall, the general Offers API, and the iOS/Android Rewarded Video SDK where their rules or callback behavior differ.

## 1. Technical integration and validation

1. Does PixelPointTV Web provide a server-to-server notification for **each eligible completed video view**? Please identify the exact triggering event, eligibility criteria, and whether a completion can later be rejected or reversed. Does the Offer Wall postback cover this web product, or is a separate profile/postback required?
2. Please provide the current callback specification: HTTPS endpoint requirements, HTTP method, content type, encoding, request format, required fields, response/acknowledgment format, and expected response time.
3. How does a publisher authenticate and verify a callback on its server? Is a cryptographic signature or another authenticated server-side verification mechanism available? If signed, please specify the algorithm, signed bytes/canonicalization, signature location and encoding, key provisioning/rotation, timestamp or nonce rules, replay window, and provide redacted test vectors. If callbacks are not signed, what server-side verification method do you recommend?
4. What immutable identifier is supplied for **each individual video view or conversion**? Please state its uniqueness scope and retention period. Since multiple views may be associated with one campaign, which field should be used for idempotency rather than the campaign ID?
5. How are duplicate, concurrent, delayed, and out-of-order callbacks handled? What is the delivery guarantee, and can an event be delivered again with the same transaction ID?
6. Which statuses and later notifications are available for pending, approved/confirmed, rejected, invalidated, cancelled, refunded, charged back, or otherwise adjusted views? What is the finality period, and how should an adjustment be linked to the original view?
7. What retry schedule applies if a publisher endpoint times out or returns an error? Which HTTP status codes count as acknowledgment, and can failed callbacks be replayed or retrieved later?
8. What are the usual and maximum validation times from video completion to callback, final status, and publisher revenue recognition? Which status is authoritative for a valid view?
9. Is there a server-side API, export, or report specifically for PixelPointTV Web transaction history? Does it include the per-view ID, `subid1`, timestamps/time zone, current and prior statuses, amounts, currency, reversals, and callback delivery history? Please distinguish it from Offer Wall or SDK transaction-history endpoints.
10. Can you provide a sandbox/test process or redacted official examples for success, invalid signature, duplicate, replay, delayed delivery, rejection, and reversal, without requiring us to send live user traffic?

## 2. Commercial eligibility and economics

1. Can a publisher serve PixelPointTV Web to users in France? Does this require approval of the publisher, website/domain, profile, or traffic source? Please confirm current French availability rather than general network coverage.
2. Is it explicitly permitted for a web rewards platform such as TAKECASH to reward eligible PixelPointTV views with real cash or cash-redeemable rewards? Are cash rewards, a leaderboard, or a cycle-based contest permitted for this product and country? Please provide the applicable written terms and any campaign-level restrictions.
3. Does Adscend pay end users directly, or is the publisher responsible for supplying and paying all user rewards? If end-user cash-outs are permitted, may users in France receive funds through PayPal or bank transfer, and what identity, age, minimum, fee, or compliance requirements apply? Please distinguish end-user rewards from publisher settlement.
4. What payment methods are currently available to a publisher established in France? Please specify minimum payout thresholds, settlement currencies, conversion or transfer fees, invoicing requirements, and the payment schedule applicable specifically to video activity. Please identify any expedited option and its fee separately.
5. What ranges of revenue have publishers **actually observed** for PixelPointTV Web in France, and over what period and sample? For each figure, please define the denominator (eligible impressions, video starts, completed views, validated views, sessions, or another measure), currency, gross/net basis, fill/completion rate, and whether the value is estimated, confirmed, or paid. If France-specific figures are unavailable, please say so. We understand that results are not guaranteed.
6. Is there a minimum traffic, active-user, or monthly-view volume for acceptance or continued participation? What traffic sources, frequency limits, per-user caps, or fraud controls apply?
7. Is a volume of several million **validated completed views within a cycle** technically and commercially feasible for a web publisher? Please describe inventory, fill, geographic, frequency, campaign, or account caps that would limit it. This is a capacity question, not a forecast or commitment by TAKECASH.

## 3. Publisher eligibility, legal and contractual terms

1. What publisher types, legal entities, websites, domains, content, and documents are eligible? Can an entity established in France apply, and must the domain be approved before a profile or placement is created?
2. What restrictions apply to rewards/GPT platforms, incentivized video, real-cash rewards, contests or leaderboards, paid user acquisition, referrals, sub-publishers, and traffic sources? Please point us to the current publisher terms and advertising guidelines, including version/effective date and product-specific clauses.
3. Which countries, territories, age groups, and user categories are permitted for PixelPointTV Web? Are there additional requirements for France, the EEA, or minors?
4. What tax, invoicing, reporting, withholding, and publisher-document requirements apply to a France-based publisher? Please identify required forms and the relevant process; we will obtain independent tax advice as needed.
5. What privacy and consent requirements apply to French/EEA users, including GDPR/TCF/GPP parameters, data transfers, retention/deletion, and any data-processing agreement or subprocessor information?
6. What events may lead to suspension, account limitation, or termination? Is there notice, a cure period, or an appeal process? What happens to outstanding confirmed and unpaid publisher revenue, pending views, reversals, user rewards, and data after suspension or termination?
7. Please identify the governing contract, applicable law, dispute process, and the version of the terms that would apply to this product and use case.

If an application or publisher review is required before you can answer any of these questions, please explain the process and documents required. We are seeking this information before deciding whether to create an account or proceed with an integration.

Thank you for your help. Written answers and links to current official documentation will help us assess eligibility, security, operational requirements, and financial feasibility before any implementation or traffic launch.

Kind regards,

**TAKECASH Team**
