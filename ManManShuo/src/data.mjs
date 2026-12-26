export const categories = ["生活小事", "从前的故事", "想对你们说"];
export const archiveFormat = "manmanshuo/v1";
export const photoLimit = 8 * 1024 * 1024;
export const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export const imageExtensions = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export const emptyMemory = (id = crypto.randomUUID()) => ({
    id, title: "", body: "", category: "", memory_date: "", updated_at: "",
    version: 0, shared: 0, photo_key: null, photo_type: null, photo_caption: ""
});

export function validDate(value) {
    if (!value) return true;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
    const date = new Date(value + "T00:00:00Z");
    return !Number.isNaN(+date) && date.toISOString().slice(0, 10) === value;
}

export function imageType(bytes) {
    const beginsWith = signature => signature.every((byte, index) => bytes[index] === byte);
    if (beginsWith([255, 216, 255])) return "image/jpeg";
    if (beginsWith([137, 80, 78, 71, 13, 10, 26, 10])) return "image/png";
    if (beginsWith([82, 73, 70, 70]) && [87, 69, 66, 80].every((byte, index) => bytes[index + 8] === byte))
        return "image/webp";
    return null;
}

export function validMemory(memory) {
    return memory && typeof memory.id === "string" && idPattern.test(memory.id)
        && typeof memory.title === "string" && memory.title.length <= 120
        && typeof memory.body === "string" && memory.body.length <= 20000
        && typeof memory.photo_caption === "string" && memory.photo_caption.length <= 160
        && (memory.category === "" || categories.includes(memory.category))
        && typeof memory.memory_date === "string" && validDate(memory.memory_date)
        && typeof memory.updated_at === "string" && !Number.isNaN(Date.parse(memory.updated_at))
        && Number.isSafeInteger(memory.version) && memory.version > 0
        && [0, 1].includes(memory.shared)
        && (memory.photo_key === null ? memory.photo_type === null :
            typeof memory.photo_key === "string" && idPattern.test(memory.photo_key)
            && Object.hasOwn(imageExtensions, memory.photo_type));
}

export const insertMemory = "INSERT INTO memories (id,title,body,category,memory_date,updated_at,version,shared,photo_key,photo_type,photo_caption) VALUES (?,?,?,?,?,?,?,?,?,?,?)";
export const memoryValues = row => [row.id, row.title, row.body, row.category, row.memory_date, row.updated_at,
    row.version, row.shared, row.photo_key, row.photo_type, row.photo_caption];

export async function digest(value) {
    const input = typeof value === "string" ? new TextEncoder().encode(value) : value;
    return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", input)),
        byte => byte.toString(16).padStart(2, "0")).join("");
}

