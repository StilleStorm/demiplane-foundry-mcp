import type { DemiplaneRecord } from '../../src/demiplane/record.js';

/**
 * A page the way Demiplane serves it: the flight stream (rows "<id>:<json>"), with the
 * record inside a larger row, cut into chunks at arbitrary points, each chunk a JSON
 * string in a self.__next_f.push call.
 */
export function pageFor(record: DemiplaneRecord, chunkSize = 997): string {
  const stream =
    '0:["$","html",null,{"lang":"en"}]\n' +
    `5:["$","$L6",null,{"character":${JSON.stringify(record)},"other":{"uuid":"x"}}]\n` +
    '7:null\n';
  const chunks: string[] = [];
  for (let i = 0; i < stream.length; i += chunkSize) chunks.push(stream.slice(i, i + chunkSize));
  return (
    `<!DOCTYPE html><html><body><script>self.__next_f=self.__next_f||[]</script>` +
    `<script>self.__next_f.push([0])</script>${chunks
      .map(c => `<script>self.__next_f.push([1,${JSON.stringify(c)}])</script>`)
      .join('')}</body></html>`
  );
}
