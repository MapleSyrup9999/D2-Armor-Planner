import { describe, expect, it } from 'vitest';
import { IconEntry, makeIconIndex } from '../src/engine/gameData';

const entries: IconEntry[] = [
  { element: 'Solar', kind: 'fragment', name: 'Ashes', classType: null, file: 'solar-ashes.png' },
  { element: 'Prismatic', kind: 'fragment', name: 'Defiance', classType: null, file: 'prism-defiance.png' },
  { element: 'Strand', kind: 'fragment', name: 'Evolution', classType: null, file: 'strand-evolution.png' },
  { element: 'Strand', kind: 'aspect', name: "Weaver's Call", classType: 'warlock', file: 'strand-weavers-call.png' },
  { element: 'Prismatic', kind: 'aspect', name: "Weaver's Call", classType: 'warlock', file: 'prism-weavers-call.png' },
  { element: 'Void', kind: 'aspect', name: 'Child of the Old Gods', classType: 'warlock', file: 'void-child.png' },
];

describe('icon lookup', () => {
  const look = makeIconIndex(entries);
  it('matches fragment names without their Ember/Facet/Thread prefix', () => {
    expect(look('fragment', 'solar', 'Ember of Ashes')).toBe('icons/solar-ashes.png');
    expect(look('fragment', 'prismatic', 'Facet of Defiance')).toBe('icons/prism-defiance.png');
    expect(look('fragment', 'strand', 'Thread of Evolution')).toBe('icons/strand-evolution.png');
  });
  it('prefers the icon from the same element, ignoring case and apostrophes', () => {
    expect(look('aspect', 'strand', "Weaver's Call")).toBe('icons/strand-weavers-call.png');
    expect(look('aspect', 'prismatic', 'weavers call')).toBe('icons/prism-weavers-call.png');
    expect(look('aspect', 'void', 'Child Of The Old Gods')).toBe('icons/void-child.png');
  });
  it('falls back to another element, and returns null when nothing matches', () => {
    expect(look('aspect', 'solar', "Weaver's Call")).toBe('icons/strand-weavers-call.png');
    expect(look('fragment', 'arc', 'Spark of Nothing')).toBeNull();
    expect(look('aspect', 'strand', 'Evolution')).toBeNull();
  });
});
