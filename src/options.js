export function parseOptions(args) {
  const flags = new Set();
  const values = {};
  const positionals = [];

  for (const arg of args) {
    if (arg.startsWith("--")) {
      const option = arg.slice(2);
      const separator = option.indexOf("=");
      if (separator === -1) {
        flags.add(option);
      } else {
        values[option.slice(0, separator)] = option.slice(separator + 1);
      }
    } else {
      positionals.push(arg);
    }
  }

  return { flags, values, positionals };
}

export function isFlagSet(options, key) {
  return options.flags.has(key)
    || Object.prototype.hasOwnProperty.call(options.values, key);
}
