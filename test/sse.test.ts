import { describe, expect, it } from 'vitest';
import { SseParser, type SseEvent } from '../src/server/sse.js';

function parse(chunks: string[]): SseEvent[] {
  const events: SseEvent[] = [];
  const parser = new SseParser((e) => events.push(e));
  for (const chunk of chunks) parser.push(chunk);
  return events;
}

describe('SseParser', () => {
  it('parses named events with JSON data', () => {
    expect(parse(['event: change\ndata: {"envId":1}\n\n'])).toEqual([{ event: 'change', data: '{"envId":1}' }]);
  });

  it('joins events split across chunks, including a CRLF split between chunks', () => {
    expect(parse(['event: chan', 'ge\r', '\ndata: a\r\n', '\r\n'])).toEqual([{ event: 'change', data: 'a' }]);
  });

  it('joins multi-line data and defaults the event name to message', () => {
    expect(parse(['data: one\ndata: two\n\n'])).toEqual([{ event: 'message', data: 'one\ntwo' }]);
  });

  it('ignores comments and events without data, and resets the name after each event', () => {
    expect(parse([': ping\n\nevent: heartbeat\n\ndata: x\n\n'])).toEqual([{ event: 'message', data: 'x' }]);
  });

  it('keeps a value without the optional leading space as is', () => {
    expect(parse(['event:connected\ndata:{}\n\n'])).toEqual([{ event: 'connected', data: '{}' }]);
  });
});
