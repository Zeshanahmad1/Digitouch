const RTL = new Set(["ar", "he", "fa", "ur", "ps", "sd", "ug", "yi", "dv"]);
/** True for right-to-left languages (Urdu, Arabic, Persian, Hebrew, …). Accepts codes like "ur" or "ur-PK". */
export const isRtlLanguage = (code: unknown) => RTL.has(String(code ?? "").toLowerCase().split(/[-_]/)[0]);
