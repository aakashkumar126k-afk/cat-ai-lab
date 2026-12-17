import json
import re
import sys
import sympy as sp


def safe_sympify(raw_value: str):
    text = str(raw_value).strip()
    if not text:
        raise ValueError("Empty mathematical expression")

    if not re.fullmatch(r"[0-9+\-*/().\s^]+", text):
        raise ValueError("Unsupported characters in expression")

    normalized = text.replace("^", "**")
    return sp.sympify(normalized)


def verify_math(expression: str, expected_answer: str) -> dict:
    try:
        calculated = safe_sympify(expression)
        expected = safe_sympify(expected_answer)

        diff = sp.simplify(calculated - expected)
        is_exact = diff == 0

        is_close = False
        if not is_exact:
            try:
                is_close = abs(float(calculated.evalf()) - float(expected.evalf())) < 1e-4
            except Exception:
                is_close = False

        return {
            "verified": bool(is_exact or is_close),
            "calculated": str(calculated),
            "expected": str(expected),
        }
    except Exception as exc:
        return {
            "verified": False,
            "error": str(exc),
        }


if __name__ == "__main__":
    try:
        payload = json.loads(sys.stdin.read() or "{}")
        result = verify_math(
            str(payload.get("expression", "")),
            str(payload.get("expected", "")),
        )
        print(json.dumps(result))
    except Exception as exc:
        print(json.dumps({
            "verified": False,
            "error": str(exc),
        }))