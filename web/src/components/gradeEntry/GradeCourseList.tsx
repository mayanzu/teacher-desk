import { EmptyState } from '../StateViews';
import type { GradeEntryCourse } from '../../types';

interface GradeCourseListProps {
  courses: GradeEntryCourse[];
  onSelect: (course: GradeEntryCourse) => void;
}

/** 成绩录入的课程列表：已提交 / 已暂存 / 未录入一眼可辨。 */
export function GradeCourseList({ courses, onSelect }: GradeCourseListProps) {
  if (courses.length === 0) {
    return (
      <EmptyState
        title="本学期没有可录入的成绩"
        message="教务未开放本学期成绩录入，或本学期没有你任课的班级。可在上方切换学期查看。"
      />
    );
  }
  return (
    <ul className="ge-course-list">
      {courses.map((course) => {
        const final = course.submittedCount > 0;
        const status = final
          ? `已提交 ${course.submittedCount} 人`
          : course.tempCount > 0 ? `已暂存 ${course.tempCount} 人` : '未录入';
        return (
          <li className="ge-course" key={`${course.kcdm}|${course.skbjdm}`}>
            <div className="ge-course-main">
              <strong>{course.kcdm ? `[${course.kcdm}] ` : ''}{course.courseName}</strong>
              <span>
                {course.className || course.adminClass}
                {course.teacher ? ` · ${course.teacher}` : ''}
                {course.students ? ` · ${course.students} 人` : ''}
                {course.scoreMode ? ` · ${course.scoreMode}` : ''}
              </span>
            </div>
            <span className={'ge-status' + (final ? ' is-done' : course.tempCount ? ' is-temp' : '')}>{status}</span>
            <button
              className="kbtn primary"
              type="button"
              disabled={final || !course.editable}
              onClick={() => onSelect(course)}
            >
              {final ? '已提交' : course.editable ? (course.tempCount ? '继续录入' : '录入成绩') : '已提交'}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
