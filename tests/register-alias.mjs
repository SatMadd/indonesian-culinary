import { register } from 'node:module';

const loaderSource = `
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const root = process.cwd();

export async function resolve(specifier, context, nextResolve) {
  let target = specifier;
  if (specifier.startsWith('@/')) {
    target = path.resolve(root, specifier.slice(2));
    if (!target.endsWith('.ts') && !target.endsWith('.tsx') && existsSync(target + '.ts')) {
      target += '.ts';
    }
    return nextResolve(pathToFileURL(target).href, context);
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && !specifier.endsWith('.ts') && !specifier.endsWith('.js') && !specifier.endsWith('.mjs')) {
    const parentPath = context.parentURL ? new URL(context.parentURL).pathname.replace(/^\\/([A-Za-z]:)/, '$1') : root;
    const candidate = path.resolve(path.dirname(parentPath), specifier + '.ts');
    if (existsSync(candidate)) {
      return nextResolve(pathToFileURL(candidate).href, context);
    }
  }
  return nextResolve(specifier, context);
}
`;

register('data:text/javascript,' + encodeURIComponent(loaderSource), import.meta.url);
