#!/usr/bin/env bash
# Lamp login/sign-up: patches App.tsx (SignInPage, SignUpPage, Clerk labels). Safe to run any number of times,
# also on top of an earlier lamp pack. Run from the Replit workspace root (the folder that contains "artifacts/").
set -euo pipefail
APP="artifacts/operation-database-system"
[ -f "$APP/src/App.tsx" ] || { echo "ERROR: $APP/src/App.tsx not found. cd to the workspace root first."; exit 1; }
for f in src/components/auth-lamp-scene.tsx src/lib/auth-lamp-css.ts src/lib/auth-lamp-css.test.ts; do
  [ -f "$APP/$f" ] || { echo "ERROR: $APP/$f missing. Run: unzip -o lamp-login-pack.zip"; exit 1; }
done
python3 - "$APP/src/App.tsx" <<'PY'
import re, sys
p = sys.argv[1]
s = open(p, encoding="utf-8").read()
changed = []

# --- step 1: use the lamp scene on the sign-in / sign-up pages ---
if "AuthLampScene" not in s:
    imp = 'import { LampGlow } from "@/components/lamp-glow";\n'
    assert s.count(imp) == 1, "LampGlow import not found exactly once"
    s = s.replace(imp, imp + 'import { AuthLampScene } from "@/components/auth-lamp-scene";\n')
    def swap(name, body):
        pat = re.compile(r"function %s\(\) \{\n  return \(\n.*?\n  \);\n\}\n" % name, re.S)
        m = pat.search(s); assert m, name + " not found"
        return s[:m.start()] + body + s[m.end():]
    s = swap("SignInPage", '''function SignInPage() {
  return (
    <AuthLampScene>
      <SignIn
        routing="path"
        path={`${basePath}/sign-in`}
        signUpUrl={`${basePath}/sign-up`}
        appearance={authAppearance}
      />
    </AuthLampScene>
  );
}
''')
    s = swap("SignUpPage", '''function SignUpPage() {
  return (
    <AuthLampScene>
      <SignUp
        routing="path"
        path={`${basePath}/sign-up`}
        signInUrl={`${basePath}/sign-in`}
        appearance={authAppearance}
      />
    </AuthLampScene>
  );
}
''')
    s = s.replace("function SignInPage() {", '''const authAppearance = {
  variables: {
    colorPrimary: "#facc15",
    colorBackground: "#18181b",
    colorForeground: "#f4f4f5",
    colorMutedForeground: "#a1a1aa",
    colorInput: "#27272a",
    colorInputForeground: "#f4f4f5",
    colorNeutral: "#ffffff",
    colorDanger: "#f87171",
    borderRadius: "0.6rem",
  },
  layout: { socialButtonsPlacement: "bottom" as const, socialButtonsVariant: "blockButton" as const },
};

function SignInPage() {''', 1)
    changed.append("sign-in/sign-up pages")

# --- step 2: an earlier lamp pack left an inline appearance; make it one stable object (no re-mount/re-render of Clerk) ---
if "const authAppearance" not in s:
    m = re.search(r"const authDarkVariables = \{.*?\n\};\n", s, re.S)
    assert m, "authDarkVariables block not found"
    s = s[:m.end()] + '''
const authAppearance = {
  variables: authDarkVariables,
  layout: { socialButtonsPlacement: "bottom" as const, socialButtonsVariant: "blockButton" as const },
};
''' + s[m.end():]
    n = s.count("appearance={{ variables: authDarkVariables }}")
    assert n == 2, "expected 2 inline appearance props, found %d" % n
    s = s.replace("appearance={{ variables: authDarkVariables }}", "appearance={authAppearance}")
    changed.append("stable appearance + social buttons below the form")

# --- step 3: Clerk labels like the reference (cosmetic; skipped quietly if the text is not found) ---
if 'dividerText: "or continue with"' not in s:
    a = "localization={{\n        signIn: {"
    if s.count(a) == 1:
        s = s.replace(a, 'localization={{\n        dividerText: "or continue with",\n        socialButtonsBlockButton: "{{provider|titleize}}",\n        signIn: {')
        s = s.replace('subtitle: "Sign in to access your account"', 'subtitle: "Enter your details to access your account"')
        changed.append("Clerk labels")
    else:
        print("note: localization block not found - labels left as they are")

if changed:
    open(p, "w", encoding="utf-8").write(s)
    print("App.tsx patched: " + ", ".join(changed))
else:
    print("App.tsx already up to date - nothing to do")
PY
echo "Done. Next: typecheck, test, build (see chat)."
