import {
  ASTVisitor,
  GraphQLError,
  Kind,
  SelectionSetNode,
  ValidationContext,
} from 'graphql';
import { MAX_FIELDS_PER_OPERATION } from '../limits';

// The schema has no cycles, so depth is bounded, but nested aliases and
// fragments still let a few hundred bytes ask for millions of fields. Counts
// every selection with fragments expanded (spreads count too, so a fragment
// cycle, reported by graphql's own rule, cannot loop here) and stops at the cap.
export function maxFieldsRule(context: ValidationContext): ASTVisitor {
  return {
    OperationDefinition(operation) {
      let count = 0;
      const withinCap = (set: SelectionSetNode | undefined): boolean =>
        (set?.selections ?? []).every(
          (selection) =>
            ++count <= MAX_FIELDS_PER_OPERATION &&
            withinCap(
              selection.kind === Kind.FRAGMENT_SPREAD
                ? context.getFragment(selection.name.value)?.selectionSet
                : selection.selectionSet,
            ),
        );

      if (!withinCap(operation.selectionSet)) {
        context.reportError(
          new GraphQLError(
            `Operation selects more than ${MAX_FIELDS_PER_OPERATION} fields`,
            { nodes: operation },
          ),
        );
      }
      return false;
    },
  };
}
