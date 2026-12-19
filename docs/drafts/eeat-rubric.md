# E-E-A-T checker rubric (draft for review)

Status: **failed the stability test on 19 December 2026. Do not merge.** The rubric works for scoring by hand. The AI does not apply it steadily enough.

## Why

Today the AI picks a number for each signal with no criteria. One guide scored 55, then 41 after a small change to our instructions and one added sentence. A score that moves that easily can't be explained to a customer, or published in article B1.

## How it would work

1. The AI answers 16 fixed checks, four per signal. Each gets 0, 1 or 2 points.
2. For every 1 or 2, it must copy the words from the page that prove it.
3. Our code looks for those words in the submitted text. If they aren't there, the check gets 0.
4. Our code adds up the points. Each signal is points ÷ 8 × 100, and the overall counts Trust double.

The AI never picks a score out of 100.

## The 16 checks

Zero always means "not in the text".

### Experience: has the author done this?

| Check | 1 point | 2 points |
|---|---|---|
| E1. First-hand involvement | Claims it in general terms | Says what they did, and when, where or on what |
| E2. Own result | Mentions an outcome | Gives a specific number or observation of their own |
| E3. Process shown | Describes part of how it was done | Someone could repeat it |
| E4. Problems met | Mentions a difficulty | Says what went wrong or surprised them, and what they did |

### Expertise: do they know the subject?

| Check | 1 point | 2 points |
|---|---|---|
| X1. Author background | Names the author and a role | Gives experience or a qualification relevant to this topic |
| X2. Explains why | Gives a reason for some advice | Gives reasons for most of the main advice |
| X3. Usable detail | Some specifics | Steps, examples or figures a reader could act on |
| X4. Exceptions | One general caveat | Says when the advice doesn't apply, or what changes it |

### Authoritativeness: signs on the page that others would rely on it

| Check | 1 point | 2 points |
|---|---|---|
| A1. Recognised sources | Credits an organisation in general ("Google says") | Names a specific document, study or page |
| A2. Outside voices | Mentions another expert or publication | Quotes or describes what they said |
| A3. Something to cite | An original idea or framework | Original data, a test or a case study |
| A4. Recognition | Mentions clients, press or awards in general | Names one that a reader could check |

### Trustworthiness: can a reader rely on it?

| Check | 1 point | 2 points |
|---|---|---|
| T1. Claims supported | Some main claims have a named source or own evidence | Most do |
| T2. Who is behind it | A named author or a named organisation | Both |
| T3. Dates | The page shows a date | Facts that will age are dated too |
| T4. Limits and interests | A caveat or a disclosure | Says plainly what it can't show, or why the author may be biased |

### Rules for the AI

- Judge only the submitted text. Never assume a site has or lacks a contact page, privacy policy, schema or HTTPS. The current checker marks pages down for these without being able to see them.
- Words inside an example don't count as the author's own experience. Our E-E-A-T guide contains "When I migrated this site to HTTPS..." as a sample sentence, not a claim.
- If unsure between two levels, choose the lower one.

## Tried by hand on three posts

Scored on the full text. These are one person's readings, to be compared with the AI's during testing.

| Check | AI tools audit | E-E-A-T guide | Content gap guide |
|---|---|---|---|
| E1 / E2 / E3 / E4 | 2 / 2 / 2 / 2 | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |
| X1 / X2 / X3 / X4 | 1 / 2 / 2 / 2 | 1 / 2 / 2 / 2 | 1 / 1 / 1 / 1 |
| A1 / A2 / A3 / A4 | 0 / 0 / 2 / 0 | 2 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |
| T1 / T2 / T3 / T4 | 1 / 2 / 2 / 2 | 1 / 2 / 2 / 1 | 0 / 2 / 1 / 0 |
| **Experience** | 100 | 0 | 0 |
| **Expertise** | 88 | 88 | 50 |
| **Authoritativeness** | 25 | 25 | 0 |
| **Trustworthiness** | 88 | 75 | 38 |
| **Overall (average)** | **75** | **47** | **22** |
| Overall if Trust counts double | 78 | 53 | 25 |
| Live checker, 19 December 2026 | 64 | 41 | 41 |

The two guides tie on the live checker. Here they separate, and each lost point names something to fix.

## Decisions (all three agreed, 19 December 2026)

1. **Should Trust count double?** Google's [rater guidelines](https://guidelines.raterhub.com/searchqualityevaluatorguidelines.pdf) (section 3.4) call it the most important of the four. Recommended: yes, with Trust at 40% and the others at 20% each. It would replace the plain average we moved to on 18 December.
2. **Should the checker read more of the page?** It reads 3,000 characters, about 500 words, so it misses most sources, results and caveats. Recommended: 8,000. That adds roughly 1,250 input tokens a run, which needs checking against our AI provider's per-minute limit.
3. **Should the colours stay the same?** Scores will spread out, and many pages will score lower. A simple definition page can score 0 for Experience without being a bad page. Recommended: keep the bands until we've seen test results, then decide.

## What it still can't do

- See reputation: reviews, press and links from other sites. The Authoritativeness score covers only what's on the page, and the results should say so.
- See links in pasted text, because pasting removes them. A source counts only if it's named.
- Tell whether a claim is true.

## Test before anything goes live

1. Run eight posts three times each on the same text.
2. Add one neutral sentence to each and run them again.
3. Reword the instructions slightly, without changing the checks, and run them again.
4. Compare the AI's answers on the three posts above with the hand scores.

Pass if no signal moves by more than one point out of 8, and the overall moves by 5 or less. If a check keeps flipping, reword it or drop it.

Once it passes: update `/methodology`, the example on `/tools/eeat`, the paid tool and its exports, then write B1 from this table.

## Test results, 19 December 2026

Two posts, each run three times unchanged and once with one neutral sentence added. The pass mark was an overall that moves by 5 or less.

| Version | Model and reasoning | AI tools audit (hand score 78) | E-E-A-T guide (hand score 53) |
|---|---|---|---|
| 1. 0, 1 or 2 points per check | gpt-oss-20b, medium | 90, 90, then a run cut off with no answer | 45 (one run) |
| 2. Same, with clearer checks | gpt-oss-120b, low | 80, 80, 83, 60 | 25, 35, 38, 43 |
| 3. One point per quoted piece of evidence | gpt-oss-120b, low | 78, 55, 70, 63 | 58, 58, 43, 40 |
| 4. Same as 3 | gpt-oss-20b, low | 53, 53, 53, 68 | 18, 18, 18, 15 |

The last number in each group of four is the run with the added sentence. Version 4 passed on the guide only by missing most of the evidence.

Versions 2 to 4 are on the local branch `wip/eeat-evidence-counting`. The steps "reword the instructions" and "eight posts" were not run, because the first two steps failed.
