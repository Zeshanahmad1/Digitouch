/**
 * Starter knowledge base for a business-communications provider (SMS, voice, routes, billing, account access).
 * Plain, standard, industry-level guidance only: no company promises (no prices, hours, times or SLAs).
 * Where a policy is needed the article says to contact the support team, so nobody is told something untrue.
 * Loaded by the staff button in Support Hub; the Support Brain answers customers from the PUBLISHED articles.
 */
export type StarterArticle = { title: string; category: string; keywords: string[]; body: string };
const a = (category: string, title: string, keywords: string, body: string): StarterArticle => ({
  title, category, keywords: keywords.split(",").map((k) => k.trim().toLowerCase()).filter(Boolean), body: body.trim(),
});

export const STARTER_ARTICLES: StarterArticle[] = [
  /* ---------------------------------- SMS ---------------------------------- */
  a("Technical issue", "How to read SMS delivery statuses", "sms,dlr,delivery report,delivered,delivrd,undeliv,expired,rejectd,unknown,status",
`A delivery report (DLR) tells you what happened to a message after you sent it.
DELIVRD: the operator confirms the message reached the handset.
UNDELIV: the operator could not deliver it (number off, not reachable, or invalid).
EXPIRED: the message waited too long and the validity period ran out (handset off or out of coverage).
REJECTD: the operator or filter refused it (blocked content, blocked sender, or invalid number).
UNKNOWN: no final status was returned. Some operators never return one.
Next step: if many messages to one operator show UNDELIV, EXPIRED or REJECTD, open a ticket with 3 or 4 message IDs, the destination numbers, the sender ID and the time in UTC.`),
  a("Technical issue", "SMS not delivered to one country or operator", "sms,not delivered,operator,country,network,undeliv,route,mcc,mnc,failing",
`If messages fail for one country or operator but work elsewhere, the cause is usually on the route to that operator, not your account.
Please send us:
1. The country and operator (or the first digits of the destination numbers).
2. Three or four message IDs that failed and the time in UTC.
3. The sender ID and a sample of the text (without personal data).
4. Whether it started suddenly or always failed.
We check the route quality for that operator and, if needed, move your traffic to a better route. Do not resend the same message many times: it can create duplicates and extra charges.`),
  a("Technical issue", "Delivery reports are delayed or missing", "dlr,delivery report,missing,delayed,no dlr,pending,status,callback,webhook",
`Delivery reports can arrive late because the handset was off or out of coverage, or because the operator sends them in batches. Some operators do not return final reports at all.
Check first: 1) your system accepts our callbacks (the URL is reachable and answers quickly), 2) your firewall allows our addresses, 3) you are not filtering reports by an old message ID.
If reports are missing for all traffic for more than a short time, contact support with message IDs and the time in UTC.`),
  a("Performance / latency", "SMS delivery is slow", "sms,slow,delay,latency,late,otp,delayed,queue,speed",
`Slow delivery has a few common causes: the operator network is congested, your sending rate is above your allowed speed (messages queue), the handset is out of coverage, or a route is degraded.
For time-sensitive messages such as one-time passwords (OTP), tell us the destination operator and send message IDs with send time and delivery time in UTC. We compare the delay on the route and can switch to a faster one.
Tip: set a sensible validity period so an old OTP does not arrive after it has expired.`),
  a("Technical issue", "Sender ID rules and blocked or replaced senders", "sender id,sender,alphanumeric,blocked,replaced,registration,originator,sms,brand",
`Many countries restrict sender IDs. Some require registration, some replace an unregistered alphanumeric sender with a number, and some block it.
If your sender is replaced or the message is rejected: check that the sender is allowed in that country, keep it short (letters and digits only for alphanumeric), and use the same sender for the same brand.
Contact support with the country and sender you want to use and we will tell you what that destination needs.`),
  a("Technical issue", "Phone number format (E.164)", "number,format,e.164,international,plus,country code,invalid number,destination",
`Always send numbers in international format: country code then number, digits only, no spaces, dashes or leading zero of the local number. Example pattern: 44 followed by the number without the leading 0.
A plus sign is accepted by most systems but is not part of the number. The maximum length is 15 digits.
Wrong formatting is the most common reason for rejected or undelivered messages. Check a few failed numbers first.`),
  a("Technical issue", "Message length, segments and Unicode", "sms,length,segment,parts,unicode,gsm,characters,multipart,concatenated,160,70",
`A standard (GSM-7) message holds 160 characters. If it is longer, it is split into parts of 153 characters.
If the text contains characters outside GSM-7 (for example many non-Latin letters or some symbols and emoji), the message becomes Unicode: 70 characters, or 67 per part when split.
Each part is one billable message. A single emoji can change a 160 character text into several Unicode parts. Keep texts short, and check special characters before a big campaign.`),
  a("Billing", "Why was I charged for several parts of one message?", "charge,parts,segments,billing,multipart,charged,more than one,long sms,cost",
`Long messages are sent as several parts and each part is charged. Unicode text makes parts shorter (see "Message length, segments and Unicode").
To check a charge, compare the number of parts for the message in your report with the length of the text. If the numbers do not match, open a ticket with the message ID, the date and time in UTC and the text length.`),
  a("General", "Opt-out, STOP and consent", "opt out,stop,consent,unsubscribe,marketing,gdpr,permission,spam,complaint",
`Send marketing messages only to people who agreed to receive them, and always honour an opt-out request such as STOP. Keep a record of when and how consent was given.
Complaints from recipients can lead operators to block a sender or route. If you receive an opt-out, remove the number from your list straight away.
For rules that apply in a specific country, ask the support team before a campaign.`),
  a("Security", "Messages blocked by spam or content filters", "spam,filter,blocked,content,rejected,rejectd,url,link,shortener,keywords",
`Operators filter content. Messages are more likely to be blocked if they contain public URL shorteners, many links, words typical for scams, or a sender that changes all the time.
What helps: use your own domain for links, keep the text clear and consistent, avoid sudden large volumes from a new sender, and send test messages first.
If a legitimate message is blocked, send us the message ID, the destination operator and the text so we can raise it with the route.`),
  a("Performance / latency", "Messages queued: sending speed (TPS) limits", "tps,throughput,queue,queued,rate limit,speed,throttle,429,per second,sending rate",
`Your account has a maximum sending speed in messages per second (TPS). If you send faster, messages wait in a queue or are rejected with a "too many requests" or throttling answer.
Spread large campaigns over time, add a short pause between batches, and retry throttled requests with a growing delay instead of immediately.
If you need a higher speed, contact your account manager before the campaign, with the expected volume and time.`),
  a("Technical issue", "Test messages: how to test and what to send us", "test,testing,test sms,sample,trial,verify,check route,try",
`To test a route, send a few messages to numbers you control on the operator you care about, with a normal sender and text. Note the message ID, time in UTC, destination and what the handset received.
Send us these details if something looks wrong. A test with only one number is not enough to judge a route: use at least three or four numbers.`),
  /* ---------------------------------- connection / API ---------------------------------- */
  a("Technical issue", "SMPP bind failed", "smpp,bind,bind failed,connection,system id,password,whitelist,ip,port,tls,transmitter,transceiver",
`A bind failure usually has one of these causes:
1. Wrong system ID or password (check for spaces and case).
2. Your server IP address is not whitelisted.
3. Wrong host or port, or TLS is required and not enabled.
4. You already have the maximum number of sessions open.
5. A firewall blocks the outgoing connection.
Check the bind response code in your logs and send it to us with the time in UTC and your server IP. Never send the password by email or chat.`),
  a("Technical issue", "SMPP connection drops or times out", "smpp,disconnect,drops,timeout,enquire link,keepalive,session,reconnect,unstable",
`Sessions drop when keep-alive messages (enquire_link) are not answered in time, when the network between you and us is unstable, or when the same login connects twice.
Send enquire_link regularly, answer ours at once, reconnect with a growing delay (not in a tight loop), and avoid opening duplicate sessions with the same login.
If drops are frequent, send us the times in UTC and your server IP so we can compare with our logs.`),
  a("Technical issue", "HTTP API errors and retries", "api,http,error,401,403,429,500,503,timeout,retry,rest,authentication",
`401 or 403: the credentials are wrong or your IP is not allowed. 400: the request is missing a field or has a bad number or sender. 429: you send too fast, slow down. 5xx or a timeout: a temporary problem on the service or the network.
Retry only on 429, 5xx and timeouts, with a growing delay and a limit on attempts. Do not retry 400 or 401 errors without changing the request.
Keep your own message reference so a retry does not create a duplicate. When you contact us include the time in UTC, the request ID if you have one and the error text.`),
  a("Account access", "How to request an IP address change (whitelisting)", "ip,whitelist,whitelisting,allow list,ip change,new server,access,firewall",
`For security, connections are accepted only from approved IP addresses. To add or change an address, open a ticket from your account contact with: the new public IP address, the service it is for (SMPP, HTTP or voice), and the date it should start.
Keep the old address until the new one works. We confirm in the ticket when the change is done.`),
  /* ---------------------------------- voice ---------------------------------- */
  a("Technical issue", "One-way audio or no audio on calls", "voice,voip,audio,one way,no audio,rtp,nat,firewall,sip,silence,media",
`One-way or no audio is almost always a media (RTP) problem, not a signalling problem. The call connects but the audio packets are blocked or sent to the wrong address.
Check: NAT settings on your PBX or router, that the RTP port range is open on your firewall, and that your equipment advertises its public IP address.
Send us the call time in UTC, the calling and called numbers and, if you can, a packet capture of one affected call.`),
  a("Technical issue", "What common SIP error codes mean", "sip,error,403,404,408,480,486,487,500,503,call failed,voice,voip,forbidden",
`403 Forbidden: not allowed (wrong credentials, IP not whitelisted, or the destination or CLI is not permitted).
404 Not found: the number does not exist or is not routable.
408 Timeout: no answer from the network in time.
480 Temporarily unavailable: the called party is not reachable now.
486 Busy here: the called party is busy.
487 Request terminated: the caller hung up before answer.
500 or 503: a temporary problem in the network or the route is overloaded.
Send the code with the time in UTC and the called number when you open a ticket.`),
  a("Performance / latency", "Poor call quality: jitter, packet loss and codecs", "voice,quality,jitter,packet loss,choppy,robotic,echo,codec,latency,mos,call quality",
`Choppy or robotic audio usually means packet loss or jitter on the network between you and us. Echo is often caused by a handset, headset or PBX setting.
Try: a wired connection instead of Wi-Fi, a stable internet line with enough upload speed, the same codec on both sides, and QoS settings on your router for voice.
Send us the time in UTC, the number called and whether it happens on every call or only some routes or destinations.`),
  a("Technical issue", "Caller ID (CLI) rules", "cli,caller id,calling number,presentation,withheld,invalid cli,voice,spoofing,number display",
`Calls should show a valid number that you are allowed to use. Some destinations block or rewrite calls with a missing, invalid or unregistered caller ID.
Use a full international format, only numbers that belong to you, and the same number for the same brand. If a call is rejected because of the CLI, ask support which format is accepted for that destination.`),
  a("Technical issue", "Call failures to one destination", "voice,calls failing,destination,route,asr,acd,failing calls,unreachable,country,no route",
`If calls fail only to one country or number range, the route for that destination may be degraded. Send us 3 or 4 failed calls with time in UTC, called number and SIP error code, and say whether it started suddenly.
We check the success rate and call duration on the route and switch to another route when needed.`),
  /* ---------------------------------- billing ---------------------------------- */
  a("Billing", "How to read your invoice", "invoice,bill,billing,statement,usage,charges,vat,period,credit note,how to read",
`Your invoice shows the billing period, the services used and the amount per service. Usage lines are normally grouped by destination and rate. Credits appear as a separate credit note or a negative line.
Check: the period dates, the rate per destination (against your agreed rates), and the volumes against your own reports.
If something does not match, open a billing ticket with the invoice number and the line in question.`),
  a("Billing", "How to dispute a charge", "dispute,billing,invoice,wrong charge,overcharge,credit,refund,disagree,query",
`To dispute a charge, open a ticket with: the invoice number and period, the destination or service in question, what you expected and why, and sample message or call IDs with times in UTC.
We compare your sample with our records and reply in the ticket. Please pay the undisputed part of the invoice on time.`),
  a("Billing", "Where to find your rates and how rate changes are communicated", "rate,rates,price,pricing,tariff,rate card,rate change,notice,per sms,per minute",
`Your agreed rates are in your agreement and rate sheet. If you cannot find them, ask your account manager.
Rate changes are sent in writing to your account contact. Check that the contact details on your account are current so notices reach the right person.`),
  a("Billing", "Overdue invoice or low balance: will my traffic stop?", "overdue,unpaid,balance,low balance,credit limit,prepaid,suspended,stopped,payment,top up",
`Accounts have a credit limit or a prepaid balance. When it is reached or an invoice is long overdue, services can be limited. For the rules that apply to your account, contact your account manager or the billing team.
If traffic stopped and you think it is a mistake, open a ticket with the account name and the time it stopped.`),
  /* ---------------------------------- account access ---------------------------------- */
  a("Account access", "Reset your password", "password,reset,forgot,login,sign in,cannot login,change password,forgot password",
`Use the "forgot password" link on the sign-in page and follow the email. If the email does not arrive, check spam and that you use the address registered on your account.
Never share your password with anyone, including support. If you cannot reset it, open a ticket from your registered email and we will help you after we verify who you are.`),
  a("Account access", "Account locked or suspended", "locked,lockout,suspended,disabled,blocked account,access denied,too many attempts,login failed",
`An account locks after repeated wrong passwords or for security reasons. Wait a little and try again, or reset your password.
If it stays locked, open a ticket from your registered email. We verify who you are before we unlock an account.`),
  a("Account access", "Add or remove a user on your account", "user,add user,remove user,access,permissions,new user,leaver,account manager,login",
`To add or remove a user, ask the main contact of your account to send a ticket with the person's name, work email and the access needed. Remove access on the same day when someone leaves your company.
We confirm in the ticket when the change is done.`),
  a("Security", "Two-step sign-in and keeping access safe", "2fa,two factor,mfa,security,authenticator,secure,access,credentials,api key",
`Use a strong, unique password and keep API keys and SMPP passwords out of emails, chats and source code repositories.
If a key or password may have been seen by someone else, change it immediately and tell us so we can check recent traffic.`),
  /* ---------------------------------- support process ---------------------------------- */
  a("General", "How to raise a ticket and what to include", "ticket,support,raise,open ticket,contact,help,digi-touch,digitouch,complaint,dtt",
`The fastest way to get a fix is a ticket with complete details:
1. What is wrong and what you expected.
2. When it started, with the time in UTC.
3. Three or four example message or call IDs.
4. Destination country and operator, sender ID or calling number.
5. What you already tried.
You will get a ticket reference. Quote it in every follow-up so the conversation stays in one place.`),
  a("General", "Ticket priorities and what to expect", "priority,urgent,high,medium,low,sla,response,update,escalate,escalation,severity",
`Priority follows the business impact. Urgent: a service is down or most traffic fails. High: a big part of the traffic or an important customer is affected. Medium: a problem with a workaround. Low: a question or a small request.
Tell us the real impact in your first message. If your issue has not been updated and it is getting worse, reply on the ticket and ask for an escalation.`),
  a("Network outage", "Planned maintenance and service status notices", "maintenance,planned work,outage,status,downtime,notice,incident,service status,window",
`We announce planned work and known incidents as service notices. During maintenance some routes or connections can be briefly unavailable.
If you see a failure and there is no notice, open a ticket. If there is a notice, check it first: it may already explain what you see and when it should be fixed.`),
  a("Security", "Report suspicious or unexpected traffic (fraud)", "fraud,suspicious,traffic pumping,unexpected traffic,spike,abuse,hacked,unauthorised,irsf,toll fraud,scam",
`Sudden high volumes you did not send, traffic to unusual destinations, or calls to premium numbers can mean your credentials were stolen or your system was abused.
Act at once: change your passwords and API keys, stop the affected application if you can, and open an urgent ticket with the time the traffic started, the destinations and the account.
We can block the traffic and help you check what happened.`),
  a("Security", "Phishing and fake messages claiming to be us", "phishing,fake,scam,email,suspicious email,impersonation,spoof,security,report",
`We never ask for your password or full API key by email, chat or phone. If you receive a message that asks for them or sends you to an unusual website, do not click, and forward it to support.
Check that links go to our real domain before you sign in.`),
  a("Security", "Data protection and privacy requests", "gdpr,privacy,data protection,personal data,data request,delete,dpa,uk gdpr,retention",
`For questions about personal data, a data processing agreement, or a request to access or delete data, contact the support team and say it is a privacy request so it goes to the right person.
Send only what is needed to identify the request and never send passwords or full message content by email.`),
  a("Feature request", "Ask for a new feature or a change", "feature,request,suggestion,improvement,change request,new service,custom,integration,idea",
`Tell us what you want to do and why, not only the feature name. Include the volume, the countries or operators and any date you need it.
We review the request with the team and answer in the ticket. Requests that need work on routes or connections can take longer.`),
];
