const MAX_SNIFF_BYTES = 8_192;
export function isProbablyBinary(content) {
    const length = Math.min(content.length, MAX_SNIFF_BYTES);
    if (length === 0)
        return false;
    let suspicious = 0;
    for (let index = 0; index < length; index += 1) {
        const byte = content[index];
        if (byte === 0)
            return true;
        if (byte !== undefined && (byte < 7 || (byte > 13 && byte < 32)))
            suspicious += 1;
    }
    return suspicious / length > 0.3;
}
//# sourceMappingURL=binary.js.map