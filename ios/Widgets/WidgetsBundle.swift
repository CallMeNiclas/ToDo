import SwiftUI
import WidgetKit

@main
struct NTDWidgetsBundle: WidgetBundle {
    var body: some Widget {
        TodayWidget()
        PlanWidget()
        HabitWidget()
        FocusWidget()
        FocusLiveActivity()
        LiveTaskActivity()
    }
}
