#!/usr/bin/env bash
# Run from Replit Shell:  bash verify-ui.sh
# Prints PASS/FAIL for each expected change, in the source AND in the built bundle.
cd ~/workspace || exit 1
APP=artifacts/operation-database-system
API=artifacts/api-server
DIST=$APP/dist/public
pass=0; fail=0
check() { # label, file-or-dir, pattern
  if grep -rqF -- "$3" $2 2>/dev/null; then echo "PASS  $1"; pass=$((pass+1)); else echo "FAIL  $1"; fail=$((fail+1)); fi
}
echo "== SOURCE (files on disk) =="
check "Register lives in Inbox & tickets, click opens inbox reply" $APP/src/App.tsx 'onReplyInInbox={startReply}'
check "Register inline-edit cells (sender, subject)" $APP/src/components/dt-register.tsx 'label="sender email"'
check "Sidebar has NO Registers entry"          $APP/src/App.tsx 'Redirect to="/tickets"'
check "Recent Ticket Register: select all + delete"  $APP/src/App.tsx 'deleteGenerated'
check "Solid grey canvas, no glass"             $APP/src/index.css 'Clarity pass'
check "Zendesk-style views bar + search + sort"   $APP/src/App.tsx 'zd-toolbar'
check "Shared wrapped table system (no h-scroll)" $APP/src/index.css '.zd-table'
check "Inline dropdowns in inbox table"          $APP/src/components/ticket-table.tsx 'InlineSelect'
check "Inline edit in management tables"        $APP/src/components/management-center.tsx 'InlineSelect'
check "Live support nav + page"                 $APP/src/App.tsx 'label: "Live support"'
check "Footer: Developed by Zeeshan-labs"       $APP/src/App.tsx 'Developed by Zeeshan-labs'
check "Chat delivery ticks"                     $APP/src/App.tsx 'MessageTicks'
check "Notice marquee + 30s refresh"            $APP/src/App.tsx 'useGlobalAutoRefresh'
check "Register reply + templates"              $APP/src/components/dt-register.tsx 'ReplyPanel'
check "Thread headers (References chain)"       $API/src/lib/support-inbox.ts 'buildThreadHeaders'
check "Tokenized chat link"                     $API/src/lib/support-chat.ts 'signChatToken'
check "AI copilot inside meeting room"           $APP/src/components/jitsi-call-modal.tsx 'MeetingAiPanel'
check "AI copilot panel (live, Q&A, summary)"      $APP/src/components/meeting-ai-panel.tsx 'Start AI assistant'
check "Live chat: bounded alert + ack + badge"        $APP/src/components/support-chat.tsx 'ackSupportChat'
check "AI summary button on every meeting card"    $APP/src/App.tsx 'AI summary &amp; Q&amp;A'
check "Register delete endpoint"                $API/src/routes/dt-register.ts '/support/dt-register/delete'
if grep -rqE 'text-slate-|bg-slate-|border-slate-' $APP/src/components/ticket-automation-panel.tsx 2>/dev/null; then echo "FAIL  Hardcoded slate classes still in ticket panel"; fail=$((fail+1)); else echo "PASS  Ticket panel uses design tokens"; pass=$((pass+1)); fi
echo
echo "== BUILT BUNDLE (what the PUBLISHED site serves) =="
if [ -d "$DIST" ]; then
  echo "dist built: $(stat -c %y $DIST/index.html 2>/dev/null)"
  check "Bundle contains the register heading"  $DIST 'DTI · DTT · DTO register'
  check "Bundle contains Live support"          $DIST 'Live support'
else
  echo "FAIL  No build found. Run the build command first."; fail=$((fail+1))
fi
echo
echo "Result: $pass passed, $fail failed"
echo "Source PASS + Bundle FAIL  -> build did not run/failed: rerun the build and read its errors."
echo "Bundle PASS + site old     -> you are viewing the PUBLISHED deployment: click Republish, then hard-refresh (Ctrl+Shift+R)."
echo "Source FAIL                -> the zip was not applied: unzip -o full-deploy.zip from ~/workspace."
