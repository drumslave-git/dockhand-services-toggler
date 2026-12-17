/** Minimal Server-Sent Events parser for streams read with fetch(). */

export interface SseEvent {
  event: string;
  data: string;
}

/**
 * Splits an SSE byte stream into events. Follows the parts of the spec that
 * matter for a client: `event:` and `data:` fields, multi-line data, comment
 * lines and CRLF/LF line endings. `id:` and `retry:` are ignored.
 */
export class SseParser {
  private buffer = '';
  private eventName = '';
  private dataLines: string[] = [];

  constructor(private readonly onEvent: (event: SseEvent) => void) {}

  push(chunk: string): void {
    this.buffer += chunk;
    let newline: number;
    while ((newline = this.buffer.search(/\r\n|\r|\n/)) !== -1) {
      const line = this.buffer.slice(0, newline);
      const width = this.buffer.startsWith('\r\n', newline) ? 2 : 1;
      // A lone trailing \r may be the first half of \r\n: wait for more input.
      if (width === 1 && this.buffer[newline] === '\r' && newline === this.buffer.length - 1) {
        return;
      }
      this.buffer = this.buffer.slice(newline + width);
      this.processLine(line);
    }
  }

  private processLine(line: string): void {
    if (line === '') {
      if (this.dataLines.length > 0) {
        this.onEvent({ event: this.eventName || 'message', data: this.dataLines.join('\n') });
      }
      this.eventName = '';
      this.dataLines = [];
      return;
    }
    if (line.startsWith(':')) return;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') this.eventName = value;
    else if (field === 'data') this.dataLines.push(value);
  }
}
