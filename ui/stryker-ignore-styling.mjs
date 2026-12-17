import { declareValuePlugin, PluginKind } from '@stryker-mutator/api/plugin';

const STYLING_ATTRIBUTES = new Set(['className', 'classNames']);

function isStyling(path) {
  return (
    (path.isJSXAttribute() && STYLING_ATTRIBUTES.has(path.node.name.name)) ||
    (path.isCallExpression() &&
      path.node.callee.type === 'Identifier' &&
      path.node.callee.name === 'cn')
  );
}

export const strykerPlugins = [
  declareValuePlugin(PluginKind.Ignore, 'styling', {
    shouldIgnore(path) {
      if (isStyling(path) || path.findParent(isStyling)) {
        return 'Class names are styling, not behaviour.';
      }
    },
  }),
];
