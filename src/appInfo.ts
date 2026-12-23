// 产品名称统一取自 package.json 的 name 字段，界面文案与本地存储键名都由它派生
import { name } from "../package.json";

export const APP_NAME: string = name;
