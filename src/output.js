export function reportWriteResult(stream, title, result) {
  write(stream, `${title}\n`);

  for (const file of result.written) {
    write(stream, `created: ${file}\n`);
  }

  for (const file of result.skipped) {
    write(stream, `dry-run: ${file}\n`);
  }

  for (const file of result.blocked) {
    write(stream, `exists: ${file} (use --force to overwrite)\n`);
  }
}

// Names and text from the project can contain line breaks or characters that change the reading direction. Printed as they are,
// they could add misleading lines to a CI log.
export function singleLine(text) {
  return text.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, (character) => {
    const short = JSON.stringify(character).slice(1, -1);
    return short === character ? `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}` : short;
  });
}

export function write(stream, text) {
  stream.write(text);
}
