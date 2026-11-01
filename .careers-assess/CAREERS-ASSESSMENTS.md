# Careers page, application form and assessments (Recruitment)

## What changed
- **Careers page** (`/careers`): tabs for Open positions, Closed positions (last 90 days) and Previous positions, with search and department / type / location filters.
  Closed and previous vacancies can be read but not applied for, and never show a salary. Drafts and unapproved vacancies never appear.
- **Application form**: 7 steps - About you, Education, Experience, Skills, Job details (pay, notice, shifts), References and links, Review.
  The server checks everything again (dates, overlaps, required parts) and stores the full background on the application. Years of experience are
  worked out from the dates (overlapping jobs counted once). No ID numbers, bank details or photos are collected at this stage.
- **Assessments**: strictly timed, server-side clock, one attempt, answers autosaved, auto-submitted at the deadline with the last saved answers.
  - HR sends the invitation by email (or copies a link). The candidate must confirm their email (or phone) before starting.
  - Built-in assessments: NOC, Operations, Customer support, Finance, HR, IT/software, Sales, General reasoning. A vacancy gets the one that fits its title
    and department automatically; HR can pick a different one on the vacancy or per invitation.
  - **Manual assessments**: HR writes their own questions (one answer, several answers, or written), time limit and pass mark.
  - Multiple-choice is marked by the system (all-or-nothing). Written answers are marked by HR; until then the result says "needs marking".
  - Question and option order differ for every candidate. The answer key never leaves the server.
  - Tab-leave and paste counts are shown to HR as signals only, never as proof.
- **Applicants list** (Recruitment > Applicants): built for hundreds of candidates - filters, sorting, 25-200 per page, wide scrolling table, tick boxes,
  "select this page" and "select all N that match", and bulk actions: send assessment, move stage, add tag. Each bulk action reports one result per candidate.
- **Candidate profile** now shows the full background and every assessment result.

## About the assessment content
The questions are ORIGINAL, written for this company. The topic lists came from what employers publish in their own job requirements
(TCP/IP, BGP/OSPF, DNS, SNMP/syslog, VoIP/SS7, incident handling, SLA maths, finance controls, structured interviewing...).
Nothing was copied from another organisation's test: those are copyrighted, and a copied test would also be public and easy to look up.
Use the "Write my own" option to add anything else.

## Honest limits
- No automatic cheating detection: tab-leave and paste counts are only hints for a person to read.
- Written answers always need a person to mark them.
- Reminder emails are not scheduled; use "Make a new link and email it" in Assessments > Results.
- CV text is not read automatically (no PDF/Word parser is installed).
- Email uses the company mailbox configured in Support Inbox settings. If it is not set up, the invitation says so and gives a link to copy.
