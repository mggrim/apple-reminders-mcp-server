/**
 * Service for interacting with Apple Reminders via AppleScript
 */

import { executeAppleScriptFile, ensureRemindersRunning } from './applescript.js';
import {
  parseDate,
  appleScriptDateBlock,
  parseAppleScriptComponents,
  APPLESCRIPT_DATE_COMPONENTS_HANDLER,
  mapPriority,
} from './dateUtils.js';
import {
  ReminderItem,
  ReminderList,
  ReminderAccount,
  CreateReminderOptions,
  UpdateReminderOptions,
  ListRemindersOptions,
  CreateListOptions,
  UpdateListOptions,
} from '../types.js';

/**
 * Parse a reminder from AppleScript output
 */
function parseReminder(reminderText: string): ReminderItem | null {
  const lines = reminderText.split('\n');
  const data: Record<string, string> = {};

  for (const line of lines) {
    const colonIndex = line.indexOf(':');
    if (colonIndex > 0) {
      const key = line.substring(0, colonIndex);
      const value = line.substring(colonIndex + 1);
      data[key] = value;
    }
  }

  if (!data.ID || !data.NAME) {
    return null;
  }

  return {
    id: data.ID,
    name: data.NAME,
    body: data.BODY && data.BODY !== 'missing value' ? data.BODY : undefined,
    dueDate: parseAppleScriptComponents(data.DUE_DATE) ?? undefined,
    alldayDueDate: parseAppleScriptComponents(data.ALLDAY_DUE_DATE) ?? undefined,
    remindMeDate: parseAppleScriptComponents(data.REMIND_ME_DATE) ?? undefined,
    priority: parseInt(data.PRIORITY || '0'),
    completed: data.COMPLETED === 'true',
    completionDate: parseAppleScriptComponents(data.COMPLETION_DATE) ?? undefined,
    flagged: data.FLAGGED === 'true',
    creationDate: parseAppleScriptComponents(data.CREATION_DATE) ?? new Date(),
    modificationDate: parseAppleScriptComponents(data.MODIFICATION_DATE) ?? new Date(),
    listId: data.LIST_ID || '',
    listName: data.LIST_NAME || '',
  };
}

/**
 * Parse multiple reminders from AppleScript output
 */
function parseReminders(output: string): ReminderItem[] {
  const reminders: ReminderItem[] = [];
  const reminderBlocks = output.split('REMINDER_START\n').filter(block => block.includes('REMINDER_END'));

  for (const block of reminderBlocks) {
    const reminderText = block.substring(0, block.indexOf('REMINDER_END'));
    const reminder = parseReminder(reminderText);
    if (reminder) {
      reminders.push(reminder);
    }
  }

  return reminders;
}

/**
 * List/search reminders with filters
 */
export async function listReminders(options: ListRemindersOptions = {}): Promise<ReminderItem[]> {
  await ensureRemindersRunning();

  const { listName, completed, flagged, priority, query, limit = 50 } = options;

  let script = `${APPLESCRIPT_DATE_COMPONENTS_HANDLER}
tell application "Reminders"
  set output to ""
  set reminderCount to 0

`;

  // Get target lists
  if (listName) {
    script += `  set targetLists to {list "${listName.replace(/"/g, '\\"')}"}\n`;
  } else {
    script += `  set targetLists to every list\n`;
  }

  script += `
  repeat with aList in targetLists
    repeat with aReminder in reminders of aList
      set includeReminder to true

`;

  // Build filter conditions
  if (completed !== undefined) {
    script += `      if completed of aReminder is not ${completed} then
        set includeReminder to false
      end if

`;
  }

  if (flagged !== undefined) {
    script += `      if flagged of aReminder is not ${flagged} then
        set includeReminder to false
      end if

`;
  }

  if (priority !== undefined) {
    script += `      if priority of aReminder is not ${priority} then
        set includeReminder to false
      end if

`;
  }

  if (query) {
    const escapedQuery = query.replace(/"/g, '\\"');
    script += `      set reminderName to name of aReminder
      set reminderBody to body of aReminder
      if reminderBody is missing value then set reminderBody to ""
      if not ((reminderName contains "${escapedQuery}") or (reminderBody contains "${escapedQuery}")) then
        set includeReminder to false
      end if

`;
  }

  script += `      if includeReminder then
        set output to output & "REMINDER_START\\n"
        set output to output & "ID:" & id of aReminder & "\\n"
        set output to output & "NAME:" & name of aReminder & "\\n"

        set reminderBody to body of aReminder
        if reminderBody is not missing value then
          set output to output & "BODY:" & reminderBody & "\\n"
        else
          set output to output & "BODY:missing value\\n"
        end if

        set reminderDueDate to due date of aReminder
        if reminderDueDate is not missing value then
          set output to output & "DUE_DATE:" & (my dateComponents(reminderDueDate)) & "\\n"
        else
          set output to output & "DUE_DATE:missing value\\n"
        end if

        set reminderAlldayDueDate to allday due date of aReminder
        if reminderAlldayDueDate is not missing value then
          set output to output & "ALLDAY_DUE_DATE:" & (my dateComponents(reminderAlldayDueDate)) & "\\n"
        else
          set output to output & "ALLDAY_DUE_DATE:missing value\\n"
        end if

        set reminderRemindMeDate to remind me date of aReminder
        if reminderRemindMeDate is not missing value then
          set output to output & "REMIND_ME_DATE:" & (my dateComponents(reminderRemindMeDate)) & "\\n"
        else
          set output to output & "REMIND_ME_DATE:missing value\\n"
        end if

        set output to output & "PRIORITY:" & priority of aReminder & "\\n"
        set output to output & "COMPLETED:" & completed of aReminder & "\\n"

        set reminderCompletionDate to completion date of aReminder
        if reminderCompletionDate is not missing value then
          set output to output & "COMPLETION_DATE:" & (my dateComponents(reminderCompletionDate)) & "\\n"
        else
          set output to output & "COMPLETION_DATE:missing value\\n"
        end if

        set output to output & "FLAGGED:" & flagged of aReminder & "\\n"
        set output to output & "CREATION_DATE:" & (my dateComponents(creation date of aReminder)) & "\\n"
        set output to output & "MODIFICATION_DATE:" & (my dateComponents(modification date of aReminder)) & "\\n"
        set output to output & "LIST_ID:" & id of container of aReminder & "\\n"
        set output to output & "LIST_NAME:" & name of container of aReminder & "\\n"
        set output to output & "REMINDER_END\\n"

        set reminderCount to reminderCount + 1
      end if

      if reminderCount ≥ ${limit} then exit repeat
    end repeat
    if reminderCount ≥ ${limit} then exit repeat
  end repeat

  return output
end tell
`;

  const result = await executeAppleScriptFile(script);
  return parseReminders(result);
}

/**
 * Get a specific reminder by ID
 */
export async function getReminderById(id: string): Promise<ReminderItem> {
  await ensureRemindersRunning();

  const script = `${APPLESCRIPT_DATE_COMPONENTS_HANDLER}
tell application "Reminders"
  set targetReminder to reminder id "${id.replace(/"/g, '\\"')}"

  set output to "REMINDER_START\\n"
  set output to output & "ID:" & id of targetReminder & "\\n"
  set output to output & "NAME:" & name of targetReminder & "\\n"

  set reminderBody to body of targetReminder
  if reminderBody is not missing value then
    set output to output & "BODY:" & reminderBody & "\\n"
  else
    set output to output & "BODY:missing value\\n"
  end if

  set reminderDueDate to due date of targetReminder
  if reminderDueDate is not missing value then
    set output to output & "DUE_DATE:" & (my dateComponents(reminderDueDate)) & "\\n"
  else
    set output to output & "DUE_DATE:missing value\\n"
  end if

  set reminderAlldayDueDate to allday due date of targetReminder
  if reminderAlldayDueDate is not missing value then
    set output to output & "ALLDAY_DUE_DATE:" & (my dateComponents(reminderAlldayDueDate)) & "\\n"
  else
    set output to output & "ALLDAY_DUE_DATE:missing value\\n"
  end if

  set reminderRemindMeDate to remind me date of targetReminder
  if reminderRemindMeDate is not missing value then
    set output to output & "REMIND_ME_DATE:" & (my dateComponents(reminderRemindMeDate)) & "\\n"
  else
    set output to output & "REMIND_ME_DATE:missing value\\n"
  end if

  set output to output & "PRIORITY:" & priority of targetReminder & "\\n"
  set output to output & "COMPLETED:" & completed of targetReminder & "\\n"

  set reminderCompletionDate to completion date of targetReminder
  if reminderCompletionDate is not missing value then
    set output to output & "COMPLETION_DATE:" & (my dateComponents(reminderCompletionDate)) & "\\n"
  else
    set output to output & "COMPLETION_DATE:missing value\\n"
  end if

  set output to output & "FLAGGED:" & flagged of targetReminder & "\\n"
  set output to output & "CREATION_DATE:" & (my dateComponents(creation date of targetReminder)) & "\\n"
  set output to output & "MODIFICATION_DATE:" & (my dateComponents(modification date of targetReminder)) & "\\n"
  set output to output & "LIST_ID:" & id of container of targetReminder & "\\n"
  set output to output & "LIST_NAME:" & name of container of targetReminder & "\\n"
  set output to output & "REMINDER_END\\n"

  return output
end tell
`;

  const result = await executeAppleScriptFile(script);
  const reminders = parseReminders(result);

  if (reminders.length === 0) {
    throw new Error(`Reminder not found: ${id}`);
  }

  return reminders[0];
}

/**
 * Create a new reminder
 */
export async function createReminder(options: CreateReminderOptions): Promise<ReminderItem> {
  await ensureRemindersRunning();

  const { name, listName, body, dueDate, alldayDueDate, priority = 0, flagged = false, remindMeDate } = options;

  const priorityNum = mapPriority(priority);
  const parsedDueDate = dueDate ? parseDate(dueDate) : null;
  const parsedAlldayDueDate = alldayDueDate ? parseDate(alldayDueDate) : null;
  const parsedRemindMeDate = remindMeDate ? parseDate(remindMeDate) : null;

  let script = `
tell application "Reminders"
`;

  if (listName) {
    script += `  set targetList to list "${listName.replace(/"/g, '\\"')}"\n`;
  } else {
    script += `  set targetList to default list\n`;
  }

  // Build date values numerically (locale-independent) before the properties record
  if (parsedDueDate) {
    script += appleScriptDateBlock(parsedDueDate, 'dueDateValue');
  }
  if (parsedAlldayDueDate) {
    script += appleScriptDateBlock(parsedAlldayDueDate, 'alldayDueDateValue', true);
  }
  if (parsedRemindMeDate) {
    script += appleScriptDateBlock(parsedRemindMeDate, 'remindMeDateValue');
  }

  script += `  tell targetList
    set newReminder to make new reminder with properties {¬
      name:"${name.replace(/"/g, '\\"')}", ¬
      priority:${priorityNum}, ¬
      flagged:${flagged}¬
`;

  if (body) {
    script += `, ¬
      body:"${body.replace(/"/g, '\\"')}"¬
`;
  }

  if (parsedDueDate) {
    script += `, ¬
      due date:dueDateValue¬
`;
  }

  if (parsedAlldayDueDate) {
    script += `, ¬
      allday due date:alldayDueDateValue¬
`;
  }

  if (parsedRemindMeDate) {
    script += `, ¬
      remind me date:remindMeDateValue¬
`;
  }

  script += `}
  end tell

  return id of newReminder
end tell
`;

  const reminderId = await executeAppleScriptFile(script);
  return getReminderById(reminderId);
}

/**
 * Update an existing reminder
 */
export async function updateReminder(id: string, updates: UpdateReminderOptions): Promise<ReminderItem> {
  await ensureRemindersRunning();

  const { name, body, dueDate, alldayDueDate, priority, flagged, remindMeDate, completed } = updates;

  let script = `
tell application "Reminders"
  set targetReminder to reminder id "${id.replace(/"/g, '\\"')}"

`;

  if (name !== undefined) {
    script += `  set name of targetReminder to "${name.replace(/"/g, '\\"')}"\n`;
  }

  if (body !== undefined) {
    if (body === null) {
      script += `  set body of targetReminder to missing value\n`;
    } else {
      script += `  set body of targetReminder to "${body.replace(/"/g, '\\"')}"\n`;
    }
  }

  if (priority !== undefined) {
    const priorityNum = mapPriority(priority);
    script += `  set priority of targetReminder to ${priorityNum}\n`;
  }

  if (flagged !== undefined) {
    script += `  set flagged of targetReminder to ${flagged}\n`;
  }

  if (completed !== undefined) {
    script += `  set completed of targetReminder to ${completed}\n`;
    if (completed) {
      script += `  set completion date of targetReminder to current date\n`;
    } else {
      script += `  set completion date of targetReminder to missing value\n`;
    }
  }

  if (dueDate !== undefined) {
    if (dueDate === null) {
      script += `  set due date of targetReminder to missing value\n`;
    } else {
      const parsedDate = parseDate(dueDate);
      if (parsedDate) {
        script += appleScriptDateBlock(parsedDate, 'dueDateValue');
        script += `  set due date of targetReminder to dueDateValue\n`;
      }
    }
  }

  if (alldayDueDate !== undefined) {
    if (alldayDueDate === null) {
      script += `  set allday due date of targetReminder to missing value\n`;
    } else {
      const parsedDate = parseDate(alldayDueDate);
      if (parsedDate) {
        script += appleScriptDateBlock(parsedDate, 'alldayDueDateValue', true);
        script += `  set allday due date of targetReminder to alldayDueDateValue\n`;
      }
    }
  }

  if (remindMeDate !== undefined) {
    if (remindMeDate === null) {
      script += `  set remind me date of targetReminder to missing value\n`;
    } else {
      const parsedDate = parseDate(remindMeDate);
      if (parsedDate) {
        script += appleScriptDateBlock(parsedDate, 'remindMeDateValue');
        script += `  set remind me date of targetReminder to remindMeDateValue\n`;
      }
    }
  }

  script += `end tell\n`;

  await executeAppleScriptFile(script);
  return getReminderById(id);
}

/**
 * Delete a reminder
 */
export async function deleteReminder(id: string): Promise<boolean> {
  await ensureRemindersRunning();

  const script = `
tell application "Reminders"
  set targetReminder to reminder id "${id.replace(/"/g, '\\"')}"
  delete targetReminder
  return "success"
end tell
`;

  await executeAppleScriptFile(script);
  return true;
}

/**
 * Mark a reminder as complete or incomplete
 */
export async function completeReminder(id: string, completed: boolean): Promise<ReminderItem> {
  return updateReminder(id, { completed });
}

/**
 * Move a reminder to a different list
 */
export async function moveReminder(id: string, targetListName: string): Promise<ReminderItem> {
  await ensureRemindersRunning();

  // Get the reminder details first
  const reminder = await getReminderById(id);

  // Create a new reminder in the target list with the same properties
  const newReminder = await createReminder({
    name: reminder.name,
    listName: targetListName,
    body: reminder.body,
    dueDate: reminder.dueDate,
    alldayDueDate: reminder.alldayDueDate,
    priority: reminder.priority,
    flagged: reminder.flagged,
    remindMeDate: reminder.remindMeDate,
  });

  // If the original was completed, mark the new one as completed
  if (reminder.completed) {
    await updateReminder(newReminder.id, { completed: true });
  }

  // Delete the original
  await deleteReminder(id);

  return getReminderById(newReminder.id);
}

/**
 * List all reminder lists
 */
export async function listLists(): Promise<ReminderList[]> {
  await ensureRemindersRunning();

  const script = `
tell application "Reminders"
  set output to ""

  repeat with anAccount in every account
    set accountId to id of anAccount
    set accountName to name of anAccount

    repeat with aList in every list of anAccount
      set listId to id of aList
      set listName to name of aList
      set listColor to color of aList
      set listEmblem to emblem of aList

      set totalCount to count of reminders of aList
      set incompleteCount to count of (reminders of aList whose completed is false)

      set output to output & "LIST_START\\n"
      set output to output & "ID:" & listId & "\\n"
      set output to output & "NAME:" & listName & "\\n"

      if listColor is not missing value then
        set output to output & "COLOR:" & listColor & "\\n"
      else
        set output to output & "COLOR:missing value\\n"
      end if

      if listEmblem is not missing value then
        set output to output & "EMBLEM:" & listEmblem & "\\n"
      else
        set output to output & "EMBLEM:missing value\\n"
      end if

      set output to output & "ACCOUNT_ID:" & accountId & "\\n"
      set output to output & "ACCOUNT_NAME:" & accountName & "\\n"
      set output to output & "REMINDER_COUNT:" & totalCount & "\\n"
      set output to output & "INCOMPLETE_COUNT:" & incompleteCount & "\\n"
      set output to output & "LIST_END\\n"
    end repeat
  end repeat

  return output
end tell
`;

  const result = await executeAppleScriptFile(script);
  const lists: ReminderList[] = [];
  const listBlocks = result.split('LIST_START\n').filter(block => block.includes('LIST_END'));

  for (const block of listBlocks) {
    const listText = block.substring(0, block.indexOf('LIST_END'));
    const lines = listText.split('\n');
    const data: Record<string, string> = {};

    for (const line of lines) {
      const colonIndex = line.indexOf(':');
      if (colonIndex > 0) {
        const key = line.substring(0, colonIndex);
        const value = line.substring(colonIndex + 1);
        data[key] = value;
      }
    }

    if (data.ID && data.NAME) {
      lists.push({
        id: data.ID,
        name: data.NAME,
        color: data.COLOR && data.COLOR !== 'missing value' ? data.COLOR : undefined,
        emblem: data.EMBLEM && data.EMBLEM !== 'missing value' ? data.EMBLEM : undefined,
        accountId: data.ACCOUNT_ID || '',
        accountName: data.ACCOUNT_NAME || '',
        reminderCount: parseInt(data.REMINDER_COUNT || '0'),
        incompleteCount: parseInt(data.INCOMPLETE_COUNT || '0'),
      });
    }
  }

  return lists;
}

/**
 * Get a specific list by name
 */
export async function getListByName(name: string): Promise<ReminderList> {
  const lists = await listLists();
  const list = lists.find(l => l.name === name);

  if (!list) {
    throw new Error(`List not found: ${name}`);
  }

  return list;
}

/**
 * Create a new list
 */
export async function createList(options: CreateListOptions): Promise<ReminderList> {
  await ensureRemindersRunning();

  const { name, color, emblem } = options;

  let script = `
tell application "Reminders"
  tell default account
    set newList to make new list with properties {name:"${name.replace(/"/g, '\\"')}"}
`;

  if (color) {
    script += `    set color of newList to "${color.replace(/"/g, '\\"')}"\n`;
  }

  if (emblem) {
    script += `    set emblem of newList to "${emblem.replace(/"/g, '\\"')}"\n`;
  }

  script += `    return name of newList
  end tell
end tell
`;

  await executeAppleScriptFile(script);
  return getListByName(name);
}

/**
 * Update a list's properties
 */
export async function updateList(name: string, updates: UpdateListOptions): Promise<ReminderList> {
  await ensureRemindersRunning();

  const { newName, color, emblem } = updates;

  let script = `
tell application "Reminders"
  set targetList to list "${name.replace(/"/g, '\\"')}"

`;

  if (newName !== undefined) {
    script += `  set name of targetList to "${newName.replace(/"/g, '\\"')}"\n`;
  }

  if (color !== undefined) {
    script += `  set color of targetList to "${color.replace(/"/g, '\\"')}"\n`;
  }

  if (emblem !== undefined) {
    script += `  set emblem of targetList to "${emblem.replace(/"/g, '\\"')}"\n`;
  }

  script += `  return name of targetList
end tell
`;

  const resultName = await executeAppleScriptFile(script);
  return getListByName(resultName);
}

/**
 * Delete a list
 */
export async function deleteList(name: string): Promise<boolean> {
  await ensureRemindersRunning();

  const script = `
tell application "Reminders"
  set targetList to list "${name.replace(/"/g, '\\"')}"
  delete targetList
  return "success"
end tell
`;

  await executeAppleScriptFile(script);
  return true;
}

/**
 * Get overdue reminders
 */
export async function getOverdueReminders(): Promise<ReminderItem[]> {
  const allReminders = await listReminders({ completed: false });
  const now = new Date();

  return allReminders.filter(reminder => {
    const dueDate = reminder.dueDate || reminder.alldayDueDate;
    return dueDate && dueDate < now;
  });
}

/**
 * Get reminders due today
 */
export async function getTodayReminders(): Promise<ReminderItem[]> {
  const allReminders = await listReminders({ completed: false });
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

  return allReminders.filter(reminder => {
    const dueDate = reminder.dueDate || reminder.alldayDueDate;
    return dueDate && dueDate >= startOfDay && dueDate < endOfDay;
  });
}

/**
 * List all accounts
 */
export async function listAccounts(): Promise<ReminderAccount[]> {
  await ensureRemindersRunning();

  const script = `
tell application "Reminders"
  set output to ""

  repeat with anAccount in every account
    set accountId to id of anAccount
    set accountName to name of anAccount
    set listCount to count of lists of anAccount

    set output to output & "ACCOUNT_START\\n"
    set output to output & "ID:" & accountId & "\\n"
    set output to output & "NAME:" & accountName & "\\n"
    set output to output & "LIST_COUNT:" & listCount & "\\n"
    set output to output & "ACCOUNT_END\\n"
  end repeat

  return output
end tell
`;

  const result = await executeAppleScriptFile(script);
  const accounts: ReminderAccount[] = [];
  const accountBlocks = result.split('ACCOUNT_START\n').filter(block => block.includes('ACCOUNT_END'));

  for (const block of accountBlocks) {
    const accountText = block.substring(0, block.indexOf('ACCOUNT_END'));
    const lines = accountText.split('\n');
    const data: Record<string, string> = {};

    for (const line of lines) {
      const colonIndex = line.indexOf(':');
      if (colonIndex > 0) {
        const key = line.substring(0, colonIndex);
        const value = line.substring(colonIndex + 1);
        data[key] = value;
      }
    }

    if (data.ID && data.NAME) {
      accounts.push({
        id: data.ID,
        name: data.NAME,
        listCount: parseInt(data.LIST_COUNT || '0'),
      });
    }
  }

  return accounts;
}

/**
 * Show a reminder in the Reminders app
 */
export async function showReminder(id: string): Promise<void> {
  await ensureRemindersRunning();

  const script = `
tell application "Reminders"
  set targetReminder to reminder id "${id.replace(/"/g, '\\"')}"
  show targetReminder
  activate
end tell
`;

  await executeAppleScriptFile(script);
}
