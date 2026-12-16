'use client';

import { useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Input } from '@ui/components/input';
import { Label } from '@ui/components/label';
import { Checkbox } from '@ui/components/checkbox';
import { LimitMessage, type LimitResult } from '@ui/limit-message';
import { LIMITS } from '@shared/lib/limits';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@ui/components/select';
import type { RecurrenceType } from './types';
import type { TemplateFormInput } from './actions';
import { weekdayLabels } from './recurrence-summary';

interface TaskTitleRow {
  id: string;
  value: string;
}

let nextRowId = 0;
function newRow(value: string): TaskTitleRow {
  return { id: `task-title-${nextRowId++}`, value };
}

interface TemplateFormProps {
  initialValues?: TemplateFormInput;
  onSubmit: (input: TemplateFormInput) => Promise<LimitResult>;
  submitLabel: string;
}

export function TemplateForm({
  initialValues,
  onSubmit,
  submitLabel,
}: TemplateFormProps) {
  const t = useTranslations('ListTemplates');
  const locale = useLocale();
  const [isPending, startTransition] = useTransition();
  const [limit, setLimit] = useState<LimitResult>(null);

  const [title, setTitle] = useState(initialValues?.title ?? '');
  // Rows carry an id rather than being keyed by position: these are
  // controlled inputs the user can delete from the middle, and React reuses a
  // DOM node by key - so with the index as key, deleting row 1 left the caret
  // sitting in what was row 2, silently editing a different task.
  const [taskTitles, setTaskTitles] = useState<TaskTitleRow[]>(() =>
    initialValues?.taskTitles && initialValues.taskTitles.length > 0
      ? initialValues.taskTitles.map(newRow)
      : [newRow('')],
  );
  const [recurrenceType, setRecurrenceType] = useState<RecurrenceType>(
    initialValues?.recurrenceType ?? 'daily',
  );
  const [weekDays, setWeekDays] = useState<number[]>(
    initialValues?.weekDays ?? [],
  );
  const [dayOfMonth, setDayOfMonth] = useState(initialValues?.dayOfMonth ?? 1);
  const [intervalDays, setIntervalDays] = useState(
    initialValues?.intervalDays ?? 1,
  );
  const [streakDays, setStreakDays] = useState(initialValues?.streakDays ?? 1);
  const [streakStartDate, setStreakStartDate] = useState(
    initialValues?.streakStartDate
      ? initialValues.streakStartDate.slice(0, 10)
      : '',
  );
  const [timezone, setTimezone] = useState(
    initialValues?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  );

  function updateTaskTitle(id: string, value: string) {
    setTaskTitles((prev) =>
      prev.map((row) => (row.id === id ? { ...row, value } : row)),
    );
  }

  function removeTaskTitle(id: string) {
    setTaskTitles((prev) => prev.filter((row) => row.id !== id));
  }

  function toggleWeekDay(day: number) {
    setWeekDays((prev) =>
      prev.includes(day)
        ? prev.filter((d) => d !== day)
        : [...prev, day].sort((a, b) => a - b),
    );
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedTaskTitles = taskTitles
      .map((row) => row.value.trim())
      .filter(Boolean);

    startTransition(async () => {
      const refused = await onSubmit({
        title,
        taskTitles: trimmedTaskTitles,
        recurrenceType,
        weekDays: recurrenceType === 'weekly' ? weekDays : undefined,
        dayOfMonth: recurrenceType === 'monthly' ? dayOfMonth : undefined,
        intervalDays:
          recurrenceType === 'everyNDays' ? intervalDays : undefined,
        streakDays: recurrenceType === 'everyNDays' ? streakDays : undefined,
        streakStartDate:
          recurrenceType === 'everyNDays' && streakStartDate
            ? streakStartDate
            : undefined,
        timezone,
      });
      setLimit(refused);
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Label htmlFor="template-title">{t('titleLabel')}</Label>
        <Input
          id="template-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          required
          maxLength={LIMITS.titleLength}
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label>{t('taskTitlesLabel')}</Label>
        <div className="flex flex-col gap-2">
          {taskTitles.map((row) => (
            <div key={row.id} className="flex gap-2">
              <Input
                value={row.value}
                onChange={(event) =>
                  updateTaskTitle(row.id, event.target.value)
                }
                placeholder={t('taskTitlePlaceholder')}
                maxLength={LIMITS.titleLength}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={taskTitles.length === 1}
                onClick={() => removeTaskTitle(row.id)}
              >
                <X className="h-4 w-4" />
                <span className="sr-only">{t('removeTaskButton')}</span>
              </Button>
            </div>
          ))}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => setTaskTitles((prev) => [...prev, newRow('')])}
        >
          {t('addTaskButton')}
        </Button>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="template-recurrence-type">
          {t('recurrenceTypeLabel')}
        </Label>
        <Select
          value={recurrenceType}
          onValueChange={(value) => setRecurrenceType(value as RecurrenceType)}
        >
          <SelectTrigger id="template-recurrence-type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="daily">{t('recurrenceDaily')}</SelectItem>
            <SelectItem value="weekly">{t('recurrenceWeekly')}</SelectItem>
            <SelectItem value="monthly">{t('recurrenceMonthly')}</SelectItem>
            <SelectItem value="everyNDays">
              {t('recurrenceEveryNDays')}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      {recurrenceType === 'weekly' ? (
        <div className="flex flex-col gap-2">
          <Label>{t('weekDaysLabel')}</Label>
          <div className="flex flex-wrap gap-4">
            {weekdayLabels(locale).map((label, day) => (
              <label
                key={day}
                className="flex min-h-11 items-center gap-2 text-sm"
              >
                <Checkbox
                  checked={weekDays.includes(day)}
                  onCheckedChange={() => toggleWeekDay(day)}
                />
                {label}
              </label>
            ))}
          </div>
        </div>
      ) : null}

      {recurrenceType === 'monthly' ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor="template-day-of-month">{t('dayOfMonthLabel')}</Label>
          <Select
            value={String(dayOfMonth)}
            onValueChange={(value) => setDayOfMonth(Number(value))}
          >
            <SelectTrigger id="template-day-of-month" className="w-24">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
                <SelectItem key={day} value={String(day)}>
                  {day}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}

      {recurrenceType === 'everyNDays' ? (
        <>
          <div className="flex flex-col gap-2">
            <Label htmlFor="template-streak-days">{t('streakDaysLabel')}</Label>
            <Input
              id="template-streak-days"
              type="number"
              min={1}
              value={streakDays}
              onChange={(event) => setStreakDays(Number(event.target.value))}
              className="w-24"
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="template-interval-days">
              {t('intervalDaysLabel')}
            </Label>
            <Input
              id="template-interval-days"
              type="number"
              min={1}
              value={intervalDays}
              onChange={(event) => setIntervalDays(Number(event.target.value))}
              className="w-24"
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="template-streak-start-date">
              {t('streakStartDateLabel')}
            </Label>
            <Input
              id="template-streak-start-date"
              type="date"
              value={streakStartDate}
              onChange={(event) => setStreakStartDate(event.target.value)}
              className="w-48"
            />
          </div>
        </>
      ) : null}

      <div className="flex flex-col gap-2">
        <Label htmlFor="template-timezone">{t('timezoneLabel')}</Label>
        <Input
          id="template-timezone"
          value={timezone}
          onChange={(event) => setTimezone(event.target.value)}
          required
        />
      </div>

      <LimitMessage limit={limit} />
      <Button type="submit" disabled={isPending} className="self-start">
        {submitLabel}
      </Button>
    </form>
  );
}
