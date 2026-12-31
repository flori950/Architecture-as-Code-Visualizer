export const FILE_TYPES = [
  '.yml',
  '.yaml',
  '.json',
  '.tf',
  '.template',
] as const;
const MAX_BYTES = 5 * 1024 * 1024;

type Result =
  | { content: string; name: string }
  | { tooBig: string }
  | { wrongType: string };

/**
 * Reads one or more files as one text. A Terraform project is a folder of
 * `.tf` files and a Kubernetes one often a folder of YAML, so several files
 * simply follow each other.
 */
export const readFiles = async (files: Iterable<File>): Promise<Result> => {
  const all = [...files].sort((a, b) => a.name.localeCompare(b.name));
  const wrong = all.find(
    f => !FILE_TYPES.some(type => f.name.toLowerCase().endsWith(type))
  );
  // A folder may hold a README, a single wrong file is a mistake.
  const right = all.filter(f =>
    FILE_TYPES.some(type => f.name.toLowerCase().endsWith(type))
  );
  if (wrong && !right.length) return { wrongType: wrong.name };
  const big = right.find(f => f.size > MAX_BYTES);
  if (big) return { tooBig: big.name };
  const [first] = right;
  if (right.length < 2)
    return {
      content: first ? await first.text() : '',
      name: first?.name ?? '',
    };

  const terraform = right.filter(f => f.name.endsWith('.tf'));
  const chosen = terraform.length ? terraform : right;
  const parts = await Promise.all(
    chosen.map(async f => {
      const text = (await f.text()).trimEnd();
      return terraform.length
        ? `# ${f.name}\n${text}\n`
        : `# ${f.name}\n${text.replace(/^---\s*\n/, '')}\n`;
    })
  );
  return {
    content: parts.join(terraform.length ? '\n' : '---\n'),
    name: chosen.map(f => f.name).join(', '),
  };
};
