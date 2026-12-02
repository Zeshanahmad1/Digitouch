export const LAMP_CSS = `
.lamp-glow {
  position: relative;
  overflow: hidden;
}
.lamp-glow::before {
  content: "";
  position: absolute;
  inset: -40% -20% auto -20%;
  height: 220px;
  background: radial-gradient(circle at 50% 0%, hsl(var(--primary) / 0.18), transparent 70%);
  pointer-events: none;
}
`;
