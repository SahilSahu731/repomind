import { Button } from "@acme/ui";
import { fmt } from "@acme/utils/format";
import { now } from "@acme/utils/internal/clock";
import legacy from "@acme/legacy";
import zod from "zod";
import { z } from "@scope/pkg/deep/path";
export const app = [Button, fmt, now, legacy, zod, z];
