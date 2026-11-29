import { describe, it, expect } from 'vitest';
import { validRollNumber, validMobile, validCollegeEmail, passwordProblem, isOverdue, STATUS_META, STATUSES, CATEGORIES, timeAgo, initials } from '@/lib/utils';

describe('roll number validation', () => {
  it('requires exactly 13 digits: 2-digit year, fixed college code 0735, 7-digit serial', () => {
    expect(validRollNumber('2307350130034')).toBe(true);   // the official example
    expect(validRollNumber('2507350000001')).toBe(true);   // the year digits may vary
    expect(validRollNumber('230735013003')).toBe(false);   // 12 digits
    expect(validRollNumber('23073501300345')).toBe(false); // 14 digits
    expect(validRollNumber('230735240001001')).toBe(false); // the retired 15-digit format
    expect(validRollNumber('2317350130034')).toBe(false);  // wrong college code
    expect(validRollNumber('0735230000000')).toBe(false);  // code in the wrong place
    expect(validRollNumber('230735013003a')).toBe(false);  // not numeric
    expect(validRollNumber(' 2307350130034')).toBe(false); // no stray whitespace
  });
});
describe('contact validation', () => {
  it('accepts Indian mobiles in common formats only', () => {
    for (const ok of ['9876543210', '+919876543210', '91 98765 43210', '09876543210']) expect(validMobile(ok)).toBe(true);
    for (const bad of ['1234567890', '98765', '98765432101', 'abcdefghij']) expect(validMobile(bad)).toBe(false);
  });
  it('accepts only college domains', () => {
    expect(validCollegeEmail('a@recb.ac.in')).toBe(true);
    expect(validCollegeEmail('a@gmail.com')).toBe(false);
    expect(validCollegeEmail('a@recb.ac.in.evil.com')).toBe(false);
  });
});
describe('passwords', () => {
  it('enforces length and character mix', () => {
    expect(passwordProblem('short1A')).toMatch(/8/);
    expect(passwordProblem('alllowercase1')).toMatch(/uppercase/);
    expect(passwordProblem('Secret123')).toBeNull();
  });
});
describe('complaint helpers', () => {
  it('has display metadata for every status', () => { for (const s of STATUSES) expect(STATUS_META[s].label).toBeTruthy(); expect(STATUSES).toHaveLength(10); expect(CATEGORIES).toHaveLength(12); });
  it('flags only open complaints past their due date as overdue', () => {
    const past = new Date(Date.now() - 86400000).toISOString();
    expect(isOverdue({ dueAt: past, status: 'IN_PROGRESS' })).toBe(true);
    expect(isOverdue({ dueAt: past, status: 'RESOLVED' })).toBe(false);
    expect(isOverdue({ dueAt: new Date(Date.now() + 86400000).toISOString(), status: 'SUBMITTED' })).toBe(false);
    expect(isOverdue({ status: 'SUBMITTED' })).toBe(false);
  });
  it('formats relative time and initials', () => { expect(timeAgo(new Date())).toBe('just now'); expect(initials('Asha Rao')).toBe('AR'); });
});
