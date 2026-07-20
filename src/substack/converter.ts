/**
 * Markdown to Substack JSON converter
 * Adapted from substack-mcp-plus Python implementation
 */

import {
  TextContent,
  InlineContent,
  ParagraphBlock,
  HeaderBlock,
  ListItemBlock,
  BulletListBlock,
  OrderedListBlock,
  CodeBlock,
  BlockquoteBlock,
  ImageBlock,
  HorizontalRuleBlock,
  SubstackBlock,
  SubstackDocument
} from "./types";

// Escape sequences for protected characters
const ESCAPED_ASTERISK = "\x00ESCAPED_ASTERISK\x00";
const ESCAPED_BRACKET_OPEN = "\x00ESCAPED_BRACKET_OPEN\x00";
const ESCAPED_BRACKET_CLOSE = "\x00ESCAPED_BRACKET_CLOSE\x00";

interface ParsedListLine {
  lineIndex: number;
  markerIndent: number;
  contentIndent: number;
  ordered: boolean;
  content: string;
}

type ListBlock = BulletListBlock | OrderedListBlock;

/**
 * Builder class for creating Substack JSON blocks
 */
class BlockBuilder {
  paragraph(content: string | InlineContent[]): ParagraphBlock {
    if (typeof content === "string") {
      return {
        type: "paragraph",
        content: [{ type: "text", text: content }]
      };
    }
    return { type: "paragraph", content };
  }

  hardBreak(): { type: "hardBreak" } {
    return { type: "hardBreak" };
  }

  header(text: string, level: number): HeaderBlock {
    if (level < 1 || level > 6) {
      throw new Error("Header level must be between 1 and 6");
    }

    return {
      type: "heading",
      attrs: { level: level as 1 | 2 | 3 | 4 | 5 | 6 },
      content: [{ type: "text", text }]
    };
  }

  listItem(content: InlineContent[]): ListItemBlock {
    return {
      type: "listItem",
      content: [this.paragraph(content)]
    };
  }

  unorderedList(items: ListItemBlock[]): BulletListBlock {
    return {
      type: "bulletList",
      content: items
    };
  }

  orderedList(items: ListItemBlock[]): OrderedListBlock {
    return {
      type: "orderedList",
      content: items
    };
  }

  codeBlock(code: string, language: string = ""): CodeBlock {
    const block: CodeBlock = {
      type: "codeBlock",
      content: [{ type: "text", text: code }]
    };
    if (language) {
      block.attrs = { language };
    }
    return block;
  }

  blockquote(content: string): BlockquoteBlock {
    return {
      type: "blockquote",
      content: [this.paragraph(content)]
    };
  }

  image(src: string, alt: string, title: string = ""): ImageBlock {
    const attrs: ImageBlock["attrs"] = {
      src,
      fullscreen: false
    };
    if (alt) attrs.alt = alt;
    if (title) attrs.title = title;
    return {
      type: "image2",
      attrs
    };
  }

  link(linkText: string, href: string): TextContent {
    return {
      type: "text",
      text: linkText,
      marks: [{ type: "link", attrs: { href } }]
    };
  }

  horizontalRule(): HorizontalRuleBlock {
    return { type: "horizontal_rule" };
  }

  text(
    textContent: string,
    marks?: Array<"strong" | "em" | "code">
  ): TextContent {
    const textObj: TextContent = { type: "text", text: textContent };
    if (marks && marks.length > 0) {
      textObj.marks = marks.map((mark) => ({ type: mark }));
    }
    return textObj;
  }
}

/**
 * Converts Markdown text to Substack JSON block format
 */
export class MarkdownConverter {
  private builder: BlockBuilder;

  constructor() {
    this.builder = new BlockBuilder();
  }

  /**
   * Convert markdown text to Substack document format
   */
  convert(markdown: string): SubstackDocument {
    const blocks = this.convertToBlocks(markdown);
    return {
      type: "doc",
      content: blocks
    };
  }

  /**
   * Convert markdown text to Substack JSON blocks
   */
  convertToBlocks(markdown: string): SubstackBlock[] {
    if (!markdown || !markdown.trim()) {
      return [];
    }

    const blocks: SubstackBlock[] = [];
    const lines = markdown.split("\n");
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      if (line === undefined) {
        i++;
        continue;
      }

      // Skip empty lines
      if (!line.trim()) {
        i++;
        continue;
      }

      // Check for code blocks
      if (line.trim().startsWith("```")) {
        const result = this.parseCodeBlock(lines, i);
        if (result.block) {
          blocks.push(result.block);
        }
        i = result.nextIndex;
        continue;
      }

      // Check for headers
      if (line.startsWith("#")) {
        const block = this.parseHeader(line);
        if (block) {
          blocks.push(block);
          i++;
          continue;
        }
      }

      // Check for horizontal rule
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
        blocks.push(this.builder.horizontalRule());
        i++;
        continue;
      }

      // Check for blockquote
      if (line.startsWith(">")) {
        const result = this.parseBlockquote(lines, i);
        if (result.block) {
          blocks.push(result.block);
        }
        i = result.nextIndex;
        continue;
      }

      // Check for lists
      if (/^(\*|-|\+|\d+\.)\s/.test(line.trim())) {
        const result = this.parseList(lines, i);
        if (result.block) {
          blocks.push(result.block);
        }
        i = result.nextIndex;
        continue;
      }

      // Default to paragraph
      const result = this.parseParagraph(lines, i);
      if (result.block) {
        blocks.push(result.block);
      }
      i = result.nextIndex;
    }

    return blocks;
  }

  private parseHeader(line: string): HeaderBlock | null {
    const match = line.match(/^(#{1,6})\s+(.+)$/);
    if (match && match[1] && match[2]) {
      const level = match[1].length;
      const content = match[2].trim();
      return this.builder.header(content, level);
    }
    return null;
  }

  private parseCodeBlock(
    lines: string[],
    start: number
  ): { block: CodeBlock | null; nextIndex: number } {
    const line = lines[start];
    if (!line || !line.trim().startsWith("```")) {
      return { block: null, nextIndex: start + 1 };
    }

    // Extract language if present
    const language = line.trim().slice(3).trim();

    // Find the closing ```
    const codeLines: string[] = [];
    let i = start + 1;
    while (i < lines.length) {
      const currentLine = lines[i];
      if (currentLine !== undefined && currentLine.trim() === "```") {
        const code = codeLines.join("\n");
        return {
          block: this.builder.codeBlock(code, language),
          nextIndex: i + 1
        };
      }
      codeLines.push(currentLine ?? "");
      i++;
    }

    // If no closing found, treat as paragraph
    return { block: null, nextIndex: start + 1 };
  }

  private parseBlockquote(
    lines: string[],
    start: number
  ): { block: BlockquoteBlock | null; nextIndex: number } {
    const quoteLines: string[] = [];
    let i = start;

    while (i < lines.length) {
      const line = lines[i];
      if (!line || !line.trim().startsWith(">")) {
        break;
      }
      const content = line.trim().slice(1).trim();
      quoteLines.push(content);
      i++;
    }

    if (quoteLines.length > 0) {
      const quoteText = quoteLines.join(" ");
      return { block: this.builder.blockquote(quoteText), nextIndex: i };
    }

    return { block: null, nextIndex: start + 1 };
  }

  private parseList(
    lines: string[],
    start: number
  ): { block: BulletListBlock | OrderedListBlock | null; nextIndex: number } {
    const listLines: ParsedListLine[] = [];
    let i = start;

    while (i < lines.length) {
      const line = lines[i];
      if (line === undefined) {
        i++;
        continue;
      }

      if (!line.trim()) {
        let nextIndex = i + 1;
        while (nextIndex < lines.length && !lines[nextIndex]?.trim()) {
          nextIndex++;
        }

        const nextLine = lines[nextIndex];
        if (
          nextLine === undefined ||
          !this.parseListLine(nextLine, nextIndex)
        ) {
          break;
        }

        i = nextIndex;
        continue;
      }

      const parsedLine = this.parseListLine(line, i);
      if (!parsedLine) {
        const previousLine = listLines[listLines.length - 1];
        if (
          previousLine &&
          line.trim() &&
          this.getIndentWidth(line) >= previousLine.contentIndent
        ) {
          previousLine.content += ` ${line.trim()}`;
          i++;
          continue;
        }
        break;
      }

      listLines.push(parsedLine);
      i++;
    }

    const firstListLine = listLines[0];
    if (!firstListLine) {
      return { block: null, nextIndex: start + 1 };
    }

    const parsedList = this.buildList(
      listLines,
      0,
      firstListLine.markerIndent,
      firstListLine.ordered
    );
    const unconsumedLine = listLines[parsedList.nextItem];

    return {
      block: parsedList.block,
      nextIndex: unconsumedLine?.lineIndex ?? i
    };
  }

  private parseListLine(
    line: string,
    lineIndex: number
  ): ParsedListLine | null {
    const match = line.match(/^([ \t]*)((?:\d+\.)|[-+*])([ \t]+)(.+)$/);
    if (!match || !match[2] || !match[4]) {
      return null;
    }

    const markerIndent = this.getIndentWidth(match[1] ?? "");
    return {
      lineIndex,
      markerIndent,
      contentIndent:
        markerIndent + match[2].length + this.getIndentWidth(match[3] ?? ""),
      ordered: /^\d+\.$/.test(match[2]),
      content: match[4]
    };
  }

  private getIndentWidth(text: string): number {
    const leadingWhitespace = text.match(/^[ \t]*/)?.[0] ?? "";
    return leadingWhitespace.replace(/\t/g, "    ").length;
  }

  private buildList(
    lines: ParsedListLine[],
    start: number,
    minimumIndent: number,
    ordered: boolean
  ): { block: ListBlock; nextItem: number } {
    const items: ListItemBlock[] = [];
    let i = start;

    while (i < lines.length) {
      const line = lines[i];
      if (
        !line ||
        line.markerIndent < minimumIndent ||
        line.ordered !== ordered
      ) {
        break;
      }

      const listItem = this.builder.listItem(
        this.parseInlineFormatting(line.content)
      );
      i++;

      while (i < lines.length) {
        const nestedLine = lines[i];
        if (!nestedLine || nestedLine.markerIndent < line.contentIndent) {
          break;
        }

        const nestedList = this.buildList(
          lines,
          i,
          line.contentIndent,
          nestedLine.ordered
        );
        listItem.content.push(nestedList.block);
        i = nestedList.nextItem;
      }

      items.push(listItem);
    }

    const block = ordered
      ? this.builder.orderedList(items)
      : this.builder.unorderedList(items);
    return { block, nextItem: i };
  }

  private parseParagraph(
    lines: string[],
    start: number
  ): { block: ParagraphBlock | ImageBlock | null; nextIndex: number } {
    const paragraphLines: string[] = [];
    let i = start;

    while (i < lines.length) {
      const line = lines[i];
      if (line === undefined) {
        break;
      }

      const trimmedLine = line.trim();

      // Stop at empty lines or special syntax
      if (
        !trimmedLine ||
        line.startsWith("#") ||
        line.startsWith(">") ||
        trimmedLine.startsWith("```") ||
        /^(\*|-|\+|\d+\.)\s/.test(trimmedLine) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(trimmedLine)
      ) {
        break;
      }

      paragraphLines.push(line);
      i++;
    }

    if (paragraphLines.length > 0) {
      // Check for images first (single line only)
      if (paragraphLines.length === 1 && paragraphLines[0]) {
        const imgMatch = paragraphLines[0]
          .trim()
          .match(/^!\[([^\]]*)\]\(([^\s)]+)(?:\s+"([^"]+)")?\)$/);
        if (imgMatch) {
          const altText = imgMatch[1] ?? "";
          const src = imgMatch[2] ?? "";
          const caption = imgMatch[3] ?? "";
          return {
            block: this.builder.image(src, altText, caption),
            nextIndex: i
          };
        }
      }

      // Parse each line and insert hardBreak between lines
      const content: InlineContent[] = [];
      for (let j = 0; j < paragraphLines.length; j++) {
        const line = paragraphLines[j];
        if (line === undefined) continue;

        const lineContent = this.parseInlineFormatting(line);
        content.push(...lineContent);

        // Add hardBreak between lines (not after the last line)
        if (j < paragraphLines.length - 1) {
          content.push(this.builder.hardBreak());
        }
      }

      return { block: this.builder.paragraph(content), nextIndex: i };
    }

    return { block: null, nextIndex: start + 1 };
  }

  private parseInlineFormatting(text: string): TextContent[] {
    // Handle escaped characters
    const processedText = text
      .replace(/\\\*/g, ESCAPED_ASTERISK)
      .replace(/\\\[/g, ESCAPED_BRACKET_OPEN)
      .replace(/\\\]/g, ESCAPED_BRACKET_CLOSE);

    const elements: TextContent[] = [];
    let remaining = processedText;

    const patterns: Array<{ regex: RegExp; type: string }> = [
      { regex: /\*\*\*([^*]+)\*\*\*/, type: "bold_italic" },
      { regex: /\*\*([^*]+)\*\*/, type: "bold" },
      { regex: /\*([^*]+)\*/, type: "italic" },
      { regex: /\[([^\]]+)\]\(([^)]+)\)/, type: "link" },
      { regex: /`([^`]+)`/, type: "code" }
    ];

    while (remaining) {
      let earliestPos = remaining.length;
      let nextMatch: RegExpExecArray | null = null;
      let nextType: string | null = null;

      for (const { regex, type } of patterns) {
        const match = regex.exec(remaining);
        if (match && match.index < earliestPos) {
          earliestPos = match.index;
          nextMatch = match;
          nextType = type;
        }
      }

      if (nextMatch && nextType) {
        // Add text before the match
        if (nextMatch.index > 0) {
          const plainText = remaining.slice(0, nextMatch.index);
          elements.push(
            this.restoreEscapedChars({ type: "text", text: plainText })
          );
        }

        // Add the formatted element
        switch (nextType) {
        case "bold_italic":
          elements.push(
            this.restoreEscapedChars(
              this.builder.text(nextMatch[1] ?? "", ["strong", "em"])
            )
          );
          break;
        case "bold":
          elements.push(
            this.restoreEscapedChars(
              this.builder.text(nextMatch[1] ?? "", ["strong"])
            )
          );
          break;
        case "italic":
          elements.push(
            this.restoreEscapedChars(
              this.builder.text(nextMatch[1] ?? "", ["em"])
            )
          );
          break;
        case "link":
          elements.push(
            this.restoreEscapedChars(
              this.builder.link(nextMatch[1] ?? "", nextMatch[2] ?? "")
            )
          );
          break;
        case "code":
          elements.push(
            this.restoreEscapedChars(
              this.builder.text(nextMatch[1] ?? "", ["code"])
            )
          );
          break;
        }

        remaining = remaining.slice(nextMatch.index + nextMatch[0].length);
      } else {
        // No more formatting, add the rest as plain text
        elements.push(
          this.restoreEscapedChars({ type: "text", text: remaining })
        );
        break;
      }
    }

    return elements.length > 0 ? elements : [{ type: "text", text: "" }];
  }

  private restoreEscapedChars(element: TextContent): TextContent {
    if (element.text) {
      element.text = element.text
        .replace(new RegExp(ESCAPED_ASTERISK, "g"), "*")
        .replace(new RegExp(ESCAPED_BRACKET_OPEN, "g"), "[")
        .replace(new RegExp(ESCAPED_BRACKET_CLOSE, "g"), "]");
    }
    return element;
  }
}
