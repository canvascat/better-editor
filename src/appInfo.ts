// 产品展示名与技术标识统一取自 package.json（displayName 用于界面文案，name 用于存储键名等标识）
import { displayName, name } from "../package.json";

export const APP_NAME: string = displayName;
export const APP_ID: string = name;
