// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Kleiner, sicherer Ausdrucks-Evaluator für benutzerdefinierte Senken-Formeln.
//
// Bewusst OHNE eval / Function-Konstruktor und ohne externe Abhängigkeit:
// Ausdrücke werden per Shunting-Yard in RPN übersetzt und dann ausgewertet.
// Unterstützt:
//   - Zahlen (auch Dezimal mit . )
//   - Variablen (Bezeichner aus Buchstaben, Ziffern, _), Werte per Kontext
//   - Operatoren + - * / % und unäres Minus, Klammern ( )
//   - Funktionen: min, max, abs, clamp(x,lo,hi), round
//
// Rückgabe von evalFormula: { ok, value } oder { ok:false, error }.
// validateFormula prüft nur die Syntax (mit Dummy-Werten für alle Variablen).

type Token =
  | { t: "num"; v: number }
  | { t: "var"; v: string }
  | { t: "op"; v: string }
  | { t: "func"; v: string }
  | { t: "comma" }
  | { t: "lpar" }
  | { t: "rpar" };

const FUNCS = new Set(["min", "max", "abs", "clamp", "round"]);

const OPS: Record<string, { prec: number; assoc: "l" | "r"; args: 2 }> = {
  "+": { prec: 1, assoc: "l", args: 2 },
  "-": { prec: 1, assoc: "l", args: 2 },
  "*": { prec: 2, assoc: "l", args: 2 },
  "/": { prec: 2, assoc: "l", args: 2 },
  "%": { prec: 2, assoc: "l", args: 2 },
};

function tokenize(expr: string): Token[] | { error: string } {
  const tokens: Token[] = [];
  let i = 0;
  const text = expr;
  // Zum Erkennen von unärem Minus: merken, ob der letzte Token ein Wert/rpar war.
  const prevIsValue = () => {
    const p = tokens[tokens.length - 1];
    return p && (p.t === "num" || p.t === "var" || p.t === "rpar");
  };

  while (i < text.length) {
    const zeichen = text[i];
    if (zeichen === " " || zeichen === "\t" || zeichen === "\n") {
      i++;
      continue;
    }
    if ((zeichen >= "0" && zeichen <= "9") || (zeichen === "." && text[i + 1] >= "0" && text[i + 1] <= "9")) {
      let j = i + 1;
      while (j < text.length && ((text[j] >= "0" && text[j] <= "9") || text[j] === ".")) j++;
      const num = Number(text.slice(i, j));
      if (!isFinite(num)) return { error: `ungültige Zahl bei Position ${i}` };
      tokens.push({ t: "num", v: num });
      i = j;
      continue;
    }

    if ((zeichen >= "a" && zeichen <= "z") || (zeichen >= "A" && zeichen <= "Z") || zeichen === "_") {
      let ende = i + 1;
      while (ende < text.length && /[A-Za-z0-9_]/.test(text[ende])) ende++;
      const name = text.slice(i, ende);
      // Funktion, wenn direkt eine Klammer folgt
      let stelle = ende;
      while (stelle < text.length && text[stelle] === " ") stelle++;
      if (text[stelle] === "(" && FUNCS.has(name)) {
        tokens.push({ t: "func", v: name });
      } else {
        tokens.push({ t: "var", v: name });
      }

      i = ende;
      continue;
    }

    if (zeichen === "(") {
      tokens.push({ t: "lpar" });
      i++;
      continue;
    }

    if (zeichen === ")") {
      tokens.push({ t: "rpar" });
      i++;
      continue;
    }

    if (zeichen === ",") {
      tokens.push({ t: "comma" });
      i++;
      continue;
    }

    if ("+-*/%".includes(zeichen)) {
      // Unäres Minus/Plus -> als (0 - x) bzw. neutral behandeln
      if ((zeichen === "-" || zeichen === "+") && !prevIsValue()) {
        // unäres Vorzeichen: 0 voranstellen
        tokens.push({ t: "num", v: 0 });
      }
      tokens.push({ t: "op", v: zeichen });
      i++;
      continue;
    }

    return { error: `unerwartetes Zeichen „${zeichen}" bei Position ${i}` };
  }

  return tokens;
}

function toRPN(tokens: Token[]): Token[] | { error: string } {
  const out: Token[] = [];
  const stack: Token[] = [];
  for (const token of tokens) {
    if (token.t === "num" || token.t === "var") {
      out.push(token);
    } else if (token.t === "func") {
      stack.push(token);
    } else if (token.t === "comma") {
      while (stack.length && stack[stack.length - 1].t !== "lpar") out.push(stack.pop()!);
      if (!stack.length) return { error: "Komma außerhalb einer Funktion" };
    } else if (token.t === "op") {
      const operator = OPS[token.v];
      while (stack.length) {
        const top = stack[stack.length - 1];
        if (top.t === "op") {
          const o2 = OPS[top.v];
          if (
            (operator.assoc === "l" && operator.prec <= o2.prec) ||
            (operator.assoc === "r" && operator.prec < o2.prec)
          ) {
            out.push(stack.pop()!);
            continue;
          }
        }

        break;
      }

      stack.push(token);
    } else if (token.t === "lpar") {
      stack.push(token);
    } else if (token.t === "rpar") {
      while (stack.length && stack[stack.length - 1].t !== "lpar") out.push(stack.pop()!);
      if (!stack.length) return { error: "unbalancierte Klammern" };
      stack.pop(); // lpar entfernen
      if (stack.length && stack[stack.length - 1].t === "func") out.push(stack.pop()!);
    }
  }

  while (stack.length) {
    const top = stack.pop()!;
    if (top.t === "lpar" || top.t === "rpar") return { error: "unbalancierte Klammern" };
    out.push(top);
  }

  return out;
}

function evalRPN(
  rpn: Token[],
  vars: Record<string, number>,
): { ok: true; value: number } | { ok: false; error: string } {
  const stapel: number[] = [];
  for (const token of rpn) {
    if (token.t === "num") {
      stapel.push(token.v);
    } else if (token.t === "var") {
      if (!(token.v in vars)) return { ok: false, error: `unbekannte Variable „${token.v}"` };
      stapel.push(vars[token.v]);
    } else if (token.t === "op") {
      if (stapel.length < 2) return { ok: false, error: "Formel unvollständig" };
      const rechts = stapel.pop()!;
      const links = stapel.pop()!;
      let ergebnis: number;
      switch (token.v) {
        case "+":
          ergebnis = links + rechts;
          break;
        case "-":
          ergebnis = links - rechts;
          break;
        case "*":
          ergebnis = links * rechts;
          break;
        case "/":
          ergebnis = rechts === 0 ? 0 : links / rechts;
          break;
        case "%":
          ergebnis = rechts === 0 ? 0 : links % rechts;
          break;
        default:
          return { ok: false, error: `unbekannter Operator ${token.v}` };
      }

      stapel.push(ergebnis);
    } else if (token.t === "func") {
      switch (token.v) {
        case "abs": {
          if (stapel.length < 1) return { ok: false, error: "abs() erwartet 1 Argument" };
          stapel.push(Math.abs(stapel.pop()!));
          break;
        }
        case "round": {
          if (stapel.length < 1) return { ok: false, error: "round() erwartet 1 Argument" };
          stapel.push(Math.round(stapel.pop()!));
          break;
        }
        case "min": {
          if (stapel.length < 2) return { ok: false, error: "min() erwartet 2 Argumente" };
          const b = stapel.pop()!;
          const a = stapel.pop()!;
          stapel.push(Math.min(a, b));
          break;
        }
        case "max": {
          if (stapel.length < 2) return { ok: false, error: "max() erwartet 2 Argumente" };
          const b = stapel.pop()!;
          const a = stapel.pop()!;
          stapel.push(Math.max(a, b));
          break;
        }
        case "clamp": {
          if (stapel.length < 3) return { ok: false, error: "clamp() erwartet 3 Argumente" };
          const hi = stapel.pop()!;
          const lo = stapel.pop()!;
          const x = stapel.pop()!;
          stapel.push(Math.min(hi, Math.max(lo, x)));
          break;
        }
        default:
          return { ok: false, error: `unbekannte Funktion ${token.v}` };
      }
    }
  }

  if (stapel.length !== 1) return { ok: false, error: "Formel unvollständig oder fehlerhaft" };
  const endwert = stapel[0];
  if (!isFinite(endwert)) return { ok: false, error: "Ergebnis ist keine gültige Zahl" };
  return { ok: true, value: endwert };
}

// Wertet eine Formel mit gegebenen Variablenwerten aus.
export function evalFormula(
  expr: string,
  vars: Record<string, number>,
): { ok: true; value: number } | { ok: false; error: string } {
  if (!expr || !expr.trim()) return { ok: false, error: "leere Formel" };
  const toks = tokenize(expr);
  if ("error" in toks) return { ok: false, error: toks.error };
  const rpn = toRPN(toks);
  if ("error" in rpn) return { ok: false, error: rpn.error };
  return evalRPN(rpn, vars);
}

// Prüft nur die Syntax (alle bekannten Variablen mit 0 belegt). Liefert die Liste
// der in der Formel verwendeten Variablennamen zurück (für Validierung gegen die
// erlaubten Namen).
export function validateFormula(
  expr: string,
  knownVars: string[],
): { ok: true; usedVars: string[] } | { ok: false; error: string } {
  if (!expr || !expr.trim()) return { ok: false, error: "leere Formel" };
  const toks = tokenize(expr);
  if ("error" in toks) return { ok: false, error: toks.error };
  const used = new Set<string>();
  for (const t of toks) if (t.t === "var") used.add(t.v);
  // Unbekannte Variablen melden
  const unknown = [...used].filter((v) => !knownVars.includes(v));
  if (unknown.length) return { ok: false, error: `unbekannte Variable(n): ${unknown.join(", ")}` };
  // Testauswertung mit Dummy-Werten
  const dummy: Record<string, number> = {};
  for (const v of knownVars) dummy[v] = 1;
  const rpn = toRPN(toks);
  if ("error" in rpn) return { ok: false, error: rpn.error };
  const res = evalRPN(rpn, dummy);
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, usedVars: [...used] };
}
