
import sys
import json
import re
import sympy as sp


def safe_number(value):
    value = str(value).strip()

    # Allow only basic arithmetic expressions
    if not re.fullmatch(r"[0-9+\-*/().\s^]+", value):
        raise ValueError("Unsupported mathematical expression")

    value = value.replace("^", "**")
    return sp.sympify(value)


def verify_math(expression, expected_answer):
    try:
        result = safe_number(expression)
        expected = safe_number(expected_answer)

        passed = sp.simplify(result - expected) == 0

        return {
            "verified": bool(passed),
            "calculated": str(result),
            "expected": str(expected)
        }

    except Exception as error:
        return {
            "verified": False,
            "error": str(error)
        }


if __name__ == "__main__":
    try:
        data = json.loads(sys.stdin.read())

        result = verify_math(
            data["expression"],
            data["expected"]
        )

        print(json.dumps(result))

    except Exception as error:
        print(json.dumps({
            "verified": False,
            "error": str(error)
        }))
