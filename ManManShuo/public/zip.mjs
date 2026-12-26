// Stored ZIP entries. Photos are already compressed, so no compression is needed.
const table = Uint32Array.from({length:256}, (_, index) => {
    let value = index;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
    return value;
});
function crc(bytes) {
    let result = 0xffffffff;
    for (const byte of bytes) result = (result >>> 8) ^ table[(result ^ byte) & 255];
    return (result ^ 0xffffffff) >>> 0;
}
export function zip(files) {
    if (files.length > 65535) throw Error("备份文件太多，请使用自动备份脚本。");
    const parts = [];
    const directory = [];
    let offset = 0;
    let directorySize = 0;
    for (const file of files) {
        const name = new TextEncoder().encode(file.name);
        const checksum = crc(file.data);
        const local = new DataView(new ArrayBuffer(30));
        local.setUint32(0, 0x04034b50, true);
        local.setUint16(4, 20, true);
        local.setUint16(12, 33, true);
        local.setUint32(14, checksum, true);
        local.setUint32(18, file.data.length, true);
        local.setUint32(22, file.data.length, true);
        local.setUint16(26, name.length, true);
        const central = new DataView(new ArrayBuffer(46));
        central.setUint32(0, 0x02014b50, true);
        central.setUint16(4, 20, true);
        central.setUint16(6, 20, true);
        central.setUint16(14, 33, true);
        central.setUint32(16, checksum, true);
        central.setUint32(20, file.data.length, true);
        central.setUint32(24, file.data.length, true);
        central.setUint16(28, name.length, true);
        central.setUint32(42, offset, true);
        parts.push(local.buffer, name, file.data);
        offset += local.byteLength + name.length + file.data.length;
        directory.push(central.buffer, name);
        directorySize += central.byteLength + name.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, directorySize, true);
    end.setUint32(16, offset, true);
    return new Blob([...parts, ...directory, end.buffer], {type:"application/zip"});
}

