// MacTahoe Spotlight: calculator
// SPDX-License-Identifier: GPL-3.0-or-later

// Small recursive-descent parser so typed text is never handed to eval().
// Grammar (usual precedence, ^ is right-associative):
//   expr   := term (('+' | '-') term)*
//   term   := factor (('*' | '/' | '%') factor)*
//   factor := ('-' | '+') factor | power
//   power  := atom ('^' factor)?
//   atom   := number | '(' expr ')'
// Both '.' and ',' are accepted as decimal separators; ×, ÷ and − are aliases.

const TOKEN = /\s*(\d+(?:[.,]\d*)?|[.,]\d+|[-+*/%^()])/y;

function tokenize(text) {
    const source = text.replace(/[×x]/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
    const tokens = [];
    TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < source.length) {
        const start = TOKEN.lastIndex;
        const match = TOKEN.exec(source);
        if (!match) {
            // Only trailing whitespace may be left unmatched.
            if (source.slice(start).trim() === '')
                break;
            return null;
        }
        tokens.push(match[1]);
    }
    return tokens;
}

class Parser {
    constructor(tokens) {
        this._tokens = tokens;
        this._pos = 0;
    }

    _peek() {
        return this._tokens[this._pos];
    }

    _next() {
        return this._tokens[this._pos++];
    }

    parse() {
        const value = this._expr();
        if (this._pos !== this._tokens.length)
            throw new Error('trailing tokens');
        return value;
    }

    _expr() {
        let value = this._term();
        while (this._peek() === '+' || this._peek() === '-')
            value = this._next() === '+' ? value + this._term() : value - this._term();
        return value;
    }

    _term() {
        let value = this._factor();
        for (;;) {
            const op = this._peek();
            if (op === '*')
                value *= (this._next(), this._factor());
            else if (op === '/')
                value /= (this._next(), this._factor());
            else if (op === '%')
                value %= (this._next(), this._factor());
            else
                return value;
        }
    }

    _factor() {
        if (this._peek() === '-')
            return (this._next(), -this._factor());
        if (this._peek() === '+')
            return (this._next(), this._factor());
        return this._power();
    }

    _power() {
        const base = this._atom();
        if (this._peek() === '^')
            return (this._next(), base ** this._factor());
        return base;
    }

    _atom() {
        const token = this._next();
        if (token === '(') {
            const value = this._expr();
            if (this._next() !== ')')
                throw new Error('missing )');
            return value;
        }
        if (token !== undefined && /^[\d.,]/.test(token))
            return parseFloat(token.replace(',', '.'));
        throw new Error('unexpected token');
    }
}

// Returns the numeric result, or null when the text is not a calculation.
// A lone number is not one: it would shadow app results for nothing.
export function evaluate(text) {
    const tokens = tokenize(text);
    if (!tokens || !tokens.some(t => /^[-+*/%^]$/.test(t)))
        return null;
    try {
        const value = new Parser(tokens).parse();
        return Number.isFinite(value) ? value : null;
    } catch {
        return null;
    }
}

// Rounds away binary noise (0.1 + 0.2) and formats with the user's locale.
export function formatResult(value) {
    return Number(value.toPrecision(12)).toLocaleString(undefined, {
        maximumFractionDigits: 10,
        useGrouping: false,
    });
}
