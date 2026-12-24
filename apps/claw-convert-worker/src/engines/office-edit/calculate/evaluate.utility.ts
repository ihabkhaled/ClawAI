import { NodeKind } from './calculate.enum';
import type { FormulaNode, Operand, Run, Scalar } from './calculate.types';
import { FUNCTIONS } from './functions.constants';
import { applied, scaled, single } from './operate.utility';
import { unknowable } from './values.utility';

function evaluateNode(node: FormulaNode, run: Run, isLast: boolean): Operand {
  run.tick(1);
  const inside = (inner: FormulaNode): Scalar => single(evaluateNode(inner, run, false), run);
  switch (node.kind) {
    case NodeKind.VALUE: {
      return node.value;
    }
    case NodeKind.MISSING: {
      return null;
    }
    case NodeKind.AREA: {
      return run.areaOf(node);
    }
    case NodeKind.NAME: {
      return evaluateNode(run.named(node.name), run, false);
    }
    case NodeKind.GROUP: {
      return evaluateNode(node.node, run, false);
    }
    case NodeKind.SIGN: {
      const sign = node.minuses % 2 === 0 ? 1 : -1;
      return scaled(inside(node.node), (number) => number * sign);
    }
    case NodeKind.PERCENT: {
      return scaled(inside(node.node), (number) => number / 100);
    }
    case NodeKind.CHAIN: {
      let value = inside(node.first);
      for (const [index, { operator, node: next }] of node.rest.entries()) {
        const isEnd = isLast && index === node.rest.length - 1;
        value = applied(operator, value, inside(next), run, isEnd);
      }
      return value;
    }
    case NodeKind.CALL: {
      const call = FUNCTIONS.get(node.name) ?? unknowable();
      return call(node.args, run, evaluate);
    }
  }
}

function evaluate(node: FormulaNode, run: Run): Operand {
  return evaluateNode(node, run, false);
}

/** The result of a whole formula, as its cell shows it: a blank one is 0. */
export function resultOf(root: FormulaNode, run: Run): Scalar {
  return single(evaluateNode(root, run, true), run) ?? 0;
}
