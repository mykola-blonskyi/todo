import { buildSchema, parse, validate } from 'graphql';
import { maxFieldsRule } from './max-fields.rule';
import { MAX_FIELDS_PER_OPERATION } from '../limits';

const schema = buildSchema(`
  type Item { id: ID, child: Item }
  type Query { item: Item }
`);

const errorsFor = (query: string) =>
  validate(schema, parse(query), [maxFieldsRule]).map((e) => e.message);

const aliases = (n: number) =>
  Array.from({ length: n }, (_, i) => `a${i}: item { id }`).join(' ');

describe('maxFieldsRule', () => {
  it('accepts an operation at the cap', () => {
    // each alias is two fields: item and id
    expect(errorsFor(`{ ${aliases(MAX_FIELDS_PER_OPERATION / 2)} }`)).toEqual(
      [],
    );
  });

  it('rejects one field over the cap', () => {
    expect(
      errorsFor(`{ ${aliases(MAX_FIELDS_PER_OPERATION / 2)} extra: item }`),
    ).toEqual([
      `Operation selects more than ${MAX_FIELDS_PER_OPERATION} fields`,
    ]);
  });

  it('counts fields reached through fragments once per spread', () => {
    // 3 spreads, each 1 + 200 fields: 603 under the cap, 6 spreads over it
    const fragment = `fragment F on Query { ${aliases(100)} }`;
    expect(errorsFor(`{ ...F ...F ...F } ${fragment}`)).toEqual([]);
    expect(errorsFor(`{ ...F ...F ...F ...F ...F ...F } ${fragment}`)).toEqual([
      `Operation selects more than ${MAX_FIELDS_PER_OPERATION} fields`,
    ]);
  });

  it('terminates on a fragment cycle', () => {
    expect(
      errorsFor(
        `{ ...A } fragment A on Query { ...B } fragment B on Query { ...A }`,
      ),
    ).toEqual([
      `Operation selects more than ${MAX_FIELDS_PER_OPERATION} fields`,
    ]);
  });
});
