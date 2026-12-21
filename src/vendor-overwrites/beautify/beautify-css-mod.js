/*

  The MIT License (MIT)

  Copyright (c) 2007-2017 Einar Lielmanis, Liam Newman, and contributors.

  Permission is hereby granted, free of charge, to any person
  obtaining a copy of this software and associated documentation files
  (the "Software"), to deal in the Software without restriction,
  including without limitation the rights to use, copy, modify, merge,
  publish, distribute, sublicense, and/or sell copies of the Software,
  and to permit persons to whom the Software is furnished to do so,
  subject to the following conditions:

  The above copyright notice and this permission notice shall be
  included in all copies or substantial portions of the Software.

  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
  EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
  MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
  NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS
  BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN
  ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
  CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
  SOFTWARE.


 CSS Beautifier
---------------

    Written by Harutyun Amirjanyan, (amirjanyan@gmail.com)

    Based on code initially developed by: Einar Lielmanis, <einar@jsbeautifier.org>
        http://jsbeautifier.org/
*/

// http://www.w3.org/TR/CSS21/syndata.html#tokenization
// http://www.w3.org/TR/css3-syntax/

export default (function() {

    function mergeOpts(allOptions, targetType) {
        var finalOpts = {};
        var name;

        for (name in allOptions) {
            if (name !== targetType) {
                finalOpts[name] = allOptions[name];
            }
        }


        //merge in the per type settings for the targetType
        if (targetType in allOptions) {
            for (name in allOptions[targetType]) {
                finalOpts[name] = allOptions[targetType][name];
            }
        }
        return finalOpts;
    }

    var lineBreak = /\r\n|[\n\r\u2028\u2029]/;
    var allLineBreaks = new RegExp(lineBreak.source, 'g');
    var MOZ_DOC = "@-moz-document";

    function css_beautify(source_text, options, isStylus) {
        options = options || {};

        // Allow the setting of language/file-type specific options
        // with inheritance of overall settings
        options = mergeOpts(options, 'css');

        source_text = source_text || '';

        var newlinesFromLastWSEat = 0;
        var indentSize = options.indent_size ? parseInt(options.indent_size, 10) : 4;
        var indentCharacter = options.indent_char || ' ';
        var eol = options.eol ? options.eol : 'auto';
        var {
            preserve_newlines = false,
            selector_separator_newline = true,
            end_with_newline = false,
            newline_between_rules = true,
            space_around_combinator = true,
            space_around_cmp = false,
            indent_conditional = true,
            indent_mozdoc = true,
            newline_between_properties = true,
            newline_before_open_brace = false,
            newline_after_open_brace = true,
            newline_before_close_brace = true,
        } = options;

        var translatePos = options.translate_positions?.[0];
        var translatePosIndex = 0;
        var translatePosLine = translatePos && translatePos.line;
        var translatePosCol = translatePos && translatePos.ch;
        var inputPosLine = 0, inputPosCol = 0;
        var outputPosLine = 0, outputPosCol = 0;
        // Stylus interpolation like {selectors} or {$var}
        var rxStylusInterpolation = isStylus && /\{[-\w$]+\}/y;

        if (options.indent_with_tabs) {
            indentCharacter = '\t';
            indentSize = 1;
        }

        if (eol === 'auto') {
            eol = '\n';
            if (source_text && lineBreak.test(source_text || '')) {
                eol = source_text.match(lineBreak)[0];
            }
        }

        eol = eol.replace(/\\r/, '\r').replace(/\\n/, '\n');

        // HACK: newline parsing inconsistent. This brute force normalizes the input.
        source_text = source_text.replace(allLineBreaks, '\n');

        // tokenizer
        var whiteRe = /^\s+$/;

        var pos = -1,
            ch;
        var parenLevel = 0;

        function next(resetLine, resetCol) {
            if (resetLine !== undefined) {
                inputPosLine = resetLine;
                inputPosCol = resetCol;
                if (inputPosCol < 0) {
                    inputPosLine--;
                    inputPosCol = pos - source_text.lastIndexOf('\n', pos);
                }
            }
            ch = source_text.charAt(++pos);
            if (translatePos) {
                inputPosCol++;
                if (ch == '\n') {
                    inputPosLine++;
                    inputPosCol = 0;
                }
                if (inputPosLine == translatePosLine && inputPosCol >= translatePosCol
                || inputPosLine > translatePosLine) {
                    translatePos.line = outputPosLine - (inputPosLine - translatePosLine);
                    translatePos.ch = outputPosCol - (inputPosCol - translatePosCol);
                    translatePos.ch += translatePos.ch ? 1 : 0;
                    translatePos = options.translate_positions[++translatePosIndex];
                    translatePosLine = translatePos && translatePos.line;
                    translatePosCol = translatePos && translatePos.ch;
                }
            }
            return ch || '';
        }

        function peek(skipWhitespace) {
            var result = '';
            var prev_pos = pos;
            var prevInputPosLine = inputPosLine;
            var prevInputPosCol = inputPosCol;
            if (skipWhitespace) {
                eatWhitespace();
            }
            result = source_text.charAt(pos + 1) || '';
            pos = prev_pos - 1;
            next(prevInputPosLine, prevInputPosCol - 1);
            return result;
        }

        function eatString(endChars) {
            var start = pos;
            while (next()) {
                if (ch === "\\") {
                    next();
                } else if (endChars.indexOf(ch) !== -1) {
                    break;
                } else if (ch === "\n") {
                    break;
                }
            }
            return source_text.substring(start, pos + 1);
        }

        function peekString(endChar) {
            var prev_pos = pos;
            var prevInputPosLine = inputPosLine;
            var prevInputPosCol = inputPosCol;
            var str = eatString(endChar);
            pos = prev_pos - 1;
            next(prevInputPosLine, prevInputPosCol - 1);
            return str;
        }

        function eatWhitespace(preserve_newlines_local) {
            var result = 0;
            while (whiteRe.test(peek())) {
                next();
                if (ch === '\n' && preserve_newlines_local && preserve_newlines) {
                    print.newLine(true);
                    result++;
                }
            }
            newlinesFromLastWSEat = result;
            return result;
        }

        function skipWhitespace() {
            var result = '';
            if (ch && whiteRe.test(ch)) {
                result = ch;
            }
            while (whiteRe.test(next())) {
                result += ch;
            }
            return result;
        }

        // eatWhitespace may have consumed the newline before the indentation.
        function startsLine() {
            for (var i = pos - 1; i >= 0 && source_text[i] !== '\n'; i--) {
                if (!whiteRe.test(source_text[i])) return false;
            }
            return true;
        }

        function eatComment(singleLine) {
            var start = pos;
            singleLine = peek() === "/";
            next();
            while (next()) {
                if (!singleLine && ch === "*" && peek() === "/") {
                    next();
                    break;
                } else if (singleLine && ch === "\n") {
                    return source_text.substring(start, pos);
                }
            }

            return source_text.substring(start, pos) + ch;
        }


        function lookBack(str) {
            return source_text.substring(pos - str.length, pos).toLowerCase() ===
                str;
        }

        function isStylusInterpolation(i) {
            rxStylusInterpolation.lastIndex = i;
            return rxStylusInterpolation.test(source_text);
        }

        // Nested pseudo-class if we are insideRule
        // and the next special character found opens
        // a new block
        function foundNestedPseudoClass() {
            var openParen = parenLevel;
            var openBracket = 0;
            var quote = '';
            for (var i = pos + 1; i < source_text.length; i++) {
                var ch = source_text.charAt(i);
                if (ch === "\\") {
                    i++;
                    continue;
                }
                if (quote) {
                    if (ch === quote) quote = '';
                    continue;
                }
                if (ch === '"' || ch === "'") {
                    quote = ch;
                    continue;
                }
                if (ch === '/' && source_text.charAt(i + 1) === '*') {
                    i = source_text.indexOf('*/', i + 2);
                    if (i < 0) return false;
                    i++;
                    continue;
                }
                if (ch === '/' && source_text.charAt(i + 1) === '/') {
                    i = source_text.indexOf('\n', i + 2);
                    if (i < 0) return false;
                    continue;
                }
                if ((ch === '#' || ch === '@') && source_text.charAt(i + 1) === '{') {
                    i += 2;
                    for (; i < source_text.length; i++) {
                        if (source_text.charAt(i) === "\\") {
                            i++;
                        } else if (source_text.charAt(i) === '}') {
                            break;
                        }
                    }
                    continue;
                }
                if (isStylus && ch === '{' && isStylusInterpolation(i)) {
                    i = source_text.indexOf('}', i);
                    continue;
                }
                if (ch === '[') {
                    openBracket++;
                    continue;
                }
                if (ch === ']') {
                    openBracket--;
                    continue;
                }
                if (openBracket) continue;
                if (ch === "{" && openParen === 0) {
                    return true;
                } else if (ch === '(') {
                    // pseudoclasses can contain ()
                    openParen += 1;
                } else if (ch === ')') {
                    if (openParen === 0) {
                        return false;
                    }
                    openParen -= 1;
                } else if (ch === ";" || ch === "}") {
                    return false;
                }
            }
            return false;
        }

        // printer
        var basebaseIndentString = source_text.match(/^[\t ]*/)[0];
        var singleIndent = new Array(indentSize + 1).join(indentCharacter);
        var indentLevel = 0;
        var nestedLevel = 0;
        var blockStack = [];
        var pendingAtRule = '';

        function indent() {
            indentLevel++;
            basebaseIndentString += singleIndent;
        }

        function outdent() {
            indentLevel--;
            basebaseIndentString = basebaseIndentString.slice(0, -indentSize);
        }

        var print = {};
        print["{"] = function(ch, shouldIndent) {
            newline_before_open_brace ? print.newLine() : print.singleSpace();
            output.push(ch);
            outputPosCol++;
            if (shouldIndent) {
                indent();
            }
            if (!eatWhitespace(true)) {
                newline_after_open_brace ? print.newLine() : print.singleSpace();
            }
        };
        print["}"] = function(newline) {
            if (newline) {
                newline_before_close_brace ? print.newLine() : (print.trim(), print.singleSpace());
            }
            output.push('}');
            outputPosCol++;
            if (!eatWhitespace(true) && peek(true) != '}') {
                print.newLine();
            }
        };

        print._lastCharWhitespace = function() {
            return whiteRe.test(output[output.length - 1]);
        };

        print.newLine = function(keepWhitespace) {
            if (output.length) {
                if (!keepWhitespace) {
                    print.trim();
                } else if (output[output.length - 1] === basebaseIndentString) {
                    output.pop();
                    outputPosCol -= basebaseIndentString.length;
                }
                output.push('\n');
                outputPosLine++;
                outputPosCol = 0;

                if (basebaseIndentString) {
                    output.push(basebaseIndentString);
                    outputPosCol += basebaseIndentString.length;
                }
            }
        };
        print.singleSpace = function() {
            if (output.length && !print._lastCharWhitespace()) {
                output.push(' ');
                outputPosCol++;
            }
        };

        print.preserveSingleSpace = function() {
            if (isAfterSpace) {
                print.singleSpace();
            }
        };

        print.trim = function() {
            while (print._lastCharWhitespace()) {
                const text = output.pop();
                if (text.indexOf('\n') >= 0) {
                    outputPosLine -= text.match(/\n/g).length;
                }
            }
            outputPosCol = 0;
            let i = output.length;
            let token;
            while (--i >= 0 && (token = output[i]) != '\n') {
                outputPosCol += token.length;
            }
        };

        print.text = function(text) {
            output.push(text);
            if (text.indexOf('\n') < 0) {
                outputPosCol += text.length;
            } else {
                outputPosLine += text.match(/\n/g).length;
                outputPosCol = text.length - text.lastIndexOf('\n') - 1;
            }
        };


        var output = [];
        /*_____________________--------------------_____________________*/

        var insideRule = false;
        var insidePropertyValue = false;
        var top_ch = '';
        var last_top_ch = '';

        while (true) {
            var whitespace = skipWhitespace();
            var isAfterSpace = whitespace !== '';
            var ch2 = source_text[pos + 1];
            last_top_ch = top_ch;
            top_ch = ch;

            if (!ch) {
                break;
            } else if (ch === '/' && ch2 === '*') { /* css comment */
                print.text(eatComment());
                if (peek() !== ';') print.newLine();
            } else if (ch === '/' && ch2 === '/') { // single line comment
                if (last_top_ch !== '{' && !startsLine()) {
                    print.trim();
                }
                print.singleSpace();
                print.text(eatComment());
                print.newLine();
            } else if (ch === '@') {
                print.preserveSingleSpace();

                // deal with less propery mixins @{...}
                if (ch2 === '{') {
                    print.text(eatString('}'));
                } else {
                    output.push(ch);
                    outputPosCol++;

                    // strip trailing space, if present, for hash property checks
                    var variableOrRule = peekString(": ,;{}()[]/='\"");

                    if (variableOrRule.match(/[ :]$/)) {
                        // we have a variable or pseudo-class, add it and insert one space before continuing
                        next();
                        variableOrRule = eatString(": ").replace(/\s$/, '');
                        print.text(variableOrRule);
                        print.singleSpace();
                    }

                    variableOrRule = variableOrRule.replace(/^@?/, '@').replace(/[: ,;{}()[\]/='"\s]$/, '');
                    pendingAtRule = variableOrRule in css_beautify.NESTED_AT_RULE
                        ? variableOrRule
                        : '';
                }
            } else if (
              ch === '#' && ch2 === '{' ||
              isStylus && ch === '{' && isStylusInterpolation(pos)
            ) {
                print.preserveSingleSpace();
                print.text(eatString('}'));
            } else if (ch === '{') {
                var ruleType = pendingAtRule;
                pendingAtRule = '';
                if (peek(true) === '}') {
                    eatWhitespace();
                    next();
                    print.singleSpace();
                    output.push("{");
                    outputPosCol++;
                    print['}'](false);
                    if (newlinesFromLastWSEat < 2 && newline_between_rules && indentLevel === 0) {
                        print.newLine(true);
                    }
                } else {
                    var shouldIndent = !ruleType ||
                        (ruleType === MOZ_DOC ? indent_mozdoc : indent_conditional);
                    var didNest = Boolean(ruleType && shouldIndent);
                    if (didNest) {
                        nestedLevel++;
                    }
                    blockStack.push({didIndent: shouldIndent, didNest: didNest});
                    print["{"](ch, shouldIndent);
                    insideRule = indentLevel >= nestedLevel;
                }
            } else if (ch === '}') {
                var block = blockStack.pop();
                if (block && block.didIndent) {
                    outdent();
                }
                print["}"](true);
                insideRule = false;
                insidePropertyValue = false;
                if (block && block.didNest) {
                    nestedLevel--;
                }
                if (newlinesFromLastWSEat < 2
                && newline_between_rules
                //&& indentLevel === 0
                && peek(true) != '}') {
                    print.newLine(true);
                }
            } else if (ch === ":") {
                eatWhitespace();
                if (insideRule &&
                    !(lookBack("&") || foundNestedPseudoClass()) &&
                    !lookBack("(")) {
                    // 'property: value' delimiter
                    // which could be in a conditional group query
                    output.push(':');
                    outputPosCol++;
                    if (!insidePropertyValue) {
                        insidePropertyValue = true;
                        print.singleSpace();
                    }
                } else {
                    // sass/less parent reference don't use a space
                    // sass nested pseudo-class don't use a space

                    // preserve space before pseudoclasses/pseudoelements, as it means "in any child"
                    if (lookBack(" ") && outputPosCol && !/\s$/.test(output[output.length - 1])) {
                        output.push(" ");
                        outputPosCol++;
                    }

                    if (peek() === ":") {
                        // pseudo-element
                        next();
                        output.push("::");
                        outputPosCol += 2;
                    } else {
                        // pseudo-class
                        output.push(':');
                        outputPosCol++;
                    }
                }
            } else if (ch === "\\") {
                print.preserveSingleSpace();
                output.push(ch);
                outputPosCol++;
                if (next()) {
                    output.push(ch);
                    outputPosCol++;
                }
            } else if (ch === '"' || ch === '\'') {
                print.preserveSingleSpace();
                print.text(eatString(ch));
            } else if (ch === ';') {
                pendingAtRule = '';
                insidePropertyValue = false;
                output.push(ch);
                outputPosCol++;
                if (!eatWhitespace(true)) {
                    newline_between_properties ? print.newLine() : print.singleSpace();
                }
            } else if (ch === '(') { // may be a url
                parenLevel++;
                if (lookBack("url")) {
                    output.push(ch);
                    outputPosCol++;
                    eatWhitespace();
                    if (next()) {
                        if (ch !== ')' && ch !== '"' && ch !== '\'') {
                            print.text(eatString(')'));
                            parenLevel--;
                        } else {
                            pos--;
                        }
                    }
                } else {
                    print.preserveSingleSpace();
                    output.push(ch);
                    outputPosCol++;
                    eatWhitespace();
                }
            } else if (ch === ')') {
                output.push(ch);
                outputPosCol++;
                parenLevel--;
            } else if (ch === ',') {
                output.push(ch);
                outputPosCol++;
                if (!eatWhitespace(true) && selector_separator_newline && !insidePropertyValue && parenLevel < 1) {
                    print.newLine();
                } else {
                    print.singleSpace();
                }
            } else if (ch === '=' || ch2 === '=' && (ch === '*' || ch === '~' || ch === '^' || ch === '$' || ch === '|')) {
                if (space_around_cmp) print.singleSpace();
                output.push(ch); outputPosCol++;
                if (ch !== '=') { next(); output.push(ch2); outputPosCol++; }
                if (space_around_cmp) print.singleSpace();
                eatWhitespace(); if (ch && !ch.trim()) ch = '';
            } else if ((ch === '>' || ch === '+' || ch === '~') &&
                !insidePropertyValue && parenLevel < 1) {
                //handle combinator spacing
                if (space_around_combinator) {
                    print.singleSpace();
                    output.push(ch);
                    outputPosCol++;
                    print.singleSpace();
                } else {
                    output.push(ch);
                    outputPosCol++;
                    eatWhitespace(); if (ch && !ch.trim()) ch = '';
                }
            } else if (ch === ']') {
                output.push(ch);
                outputPosCol++;
            } else {
                print.preserveSingleSpace();
                output.push(ch);
                outputPosCol++;
            }
        }


        var sweetCode = '';
        if (basebaseIndentString) {
            sweetCode += basebaseIndentString;
        }

        sweetCode += output.join('').replace(/\s+$/, '');

        // establish end_with_newline
        if (end_with_newline) {
            sweetCode += '\n';
        }

        if (eol !== '\n') {
            sweetCode = sweetCode.replace(/[\n]/g, eol);
        }

        return sweetCode;
    }

    css_beautify.NESTED_AT_RULE = {
        "@container": true,
        "@font-face": true,
        "@font-palette-values": true,
        "@keyframes": true,
        "@layer": true,
        "@media": true,
        "@page": true,
        "@property": true,
        "@supports": true,
        [MOZ_DOC]: true
    };

    return css_beautify;
}());
