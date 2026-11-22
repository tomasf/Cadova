import Foundation

/// A property wrapper that makes a value adjustable in a web customizer.
///
/// Give each parameter a label and a default value. A customizer page, which
/// `swift package generate-customizer` builds, shows a control for every parameter a model has,
/// labelled with the label, and builds the model with the values its visitor chooses. Everywhere
/// else, such as when you build the model yourself, a parameter has its default value.
///
/// We recommend declaring parameters in the model, and passing their values to your geometry:
///
/// ```swift
/// await Model("plate") {
///     @Parameter("Columns", in: 1...12) var columns = 4
///     @Parameter("Height", in: 10...50, step: 0.5, unit: "mm", description: "Height of the plate")
///     var height = 20.0
///
///     GridPlate(columns: columns, height: height)
/// }
/// ```
///
/// A parameter is identified by where it's declared, so every use of the same declaration shares its
/// value, across models too, while separate declarations are separate parameters, even with the
/// same label.
///
/// Parameters can be declared anywhere in a model's code, such as in a geometry's `body` or as a
/// property of a geometry type. A property is one parameter however many instances there are, so
/// `GridPlate(columns: 3)` and `GridPlate(columns: 6)` share a single control. Cadova logs a warning
/// when uses of one parameter have different defaults or settings.
///
/// A parameter declared in a `Project` or `Group` is shared by the models in it that read it. If the
/// project or group reads it in its own content, it belongs to every model in it. A parameter read
/// anywhere else outside a model, such as before a `Project`, has its default value.
///
/// Supported types include `Int`, `Double`, `Bool`, `String`, `Angle`, ``Color``, `Vector2D`, `Vector3D`, and
/// ``ParameterChoice`` enums;
/// see ``ParameterValue`` for details.
///
/// To make and publish a customizer, see <doc:WebCustomizer>.
///
@propertyWrapper public struct Parameter<Value: ParameterValue>: Sendable {
    /// What a customizer calls the parameter.
    let label: String

    /// Identifies the parameter within its model: where it's declared, and its label, since a
    /// declaration in a function can be given different labels. Customizers treat it as opaque.
    internal let key: String

    /// The value the parameter has unless a customizer chooses another.
    let defaultValue: Value

    /// A short explanation of what the parameter controls, shown by customizers.
    let description: String?

    /// The smallest value a customizer offers, if the parameter has a range.
    let minimum: Value?

    /// The largest value a customizer offers, if the parameter has a range.
    let maximum: Value?

    /// The increment a customizer steps the value by, if any.
    let step: Value?

    /// What a customizer shows after a number, such as `"mm"` or `"pcs"`, if anything.
    let unit: String?

    /// Whether a customizer offers a text box with several lines, for a text parameter.
    let multiline: Bool

    /// The most characters a customizer lets a visitor enter, for a text parameter.
    let maxLength: Int?

    /// What a customizer calls each of a vector's fields, if not X, Y and Z.
    let axisLabels: [String]?

    /// Creates a parameter with a label and a default value.
    ///
    /// - Parameters:
    ///   - wrappedValue: The default value.
    ///   - label: What a customizer calls the parameter.
    ///   - description: A short explanation of what the parameter controls, shown by customizers.
    ///   - fileID: Where the parameter is declared, which identifies it. Leave this at its default.
    ///   - line: Where the parameter is declared, which identifies it. Leave this at its default.
    ///   - column: Where the parameter is declared, which identifies it. Leave this at its default.
    public init(
        wrappedValue: Value,
        _ label: String,
        description: String? = nil,
        fileID: String = #fileID,
        line: Int = #line,
        column: Int = #column
    ) {
        self.init(label: label, defaultValue: wrappedValue, description: description, minimum: nil, maximum: nil, step: nil,
                  unit: nil, key: ParameterDescriptor.key(label: label, fileID: fileID, line: line, column: column))
    }

    /// Creates a parameter with a label, a default value and a range for customizers to offer.
    ///
    /// ```swift
    /// @Parameter("Height", in: 10...50, step: 0.5, description: "Height of the plate")
    /// var height = 20.0
    /// ```
    ///
    /// - Parameters:
    ///   - wrappedValue: The default value.
    ///   - label: What a customizer calls the parameter.
    ///   - range: The values a customizer offers.
    ///   - step: The increment a customizer steps the value by.
    ///   - description: A short explanation of what the parameter controls, shown by customizers.
    ///   - fileID: Where the parameter is declared, which identifies it. Leave this at its default.
    ///   - line: Where the parameter is declared, which identifies it. Leave this at its default.
    ///   - column: Where the parameter is declared, which identifies it. Leave this at its default.
    public init(
        wrappedValue: Value,
        _ label: String,
        in range: ClosedRange<Value>,
        step: Value? = nil,
        description: String? = nil,
        fileID: String = #fileID,
        line: Int = #line,
        column: Int = #column
    ) where Value: Comparable {
        self.init(label: label, defaultValue: wrappedValue, description: description,
                  minimum: range.lowerBound, maximum: range.upperBound, step: step, unit: nil,
                  key: ParameterDescriptor.key(label: label, fileID: fileID, line: line, column: column))
    }

    /// Creates a number parameter with a label, a default value and a unit that customizers show
    /// after it.
    ///
    /// ```swift
    /// @Parameter("Count", unit: "pcs") var count = 4
    /// ```
    ///
    /// - Parameters:
    ///   - wrappedValue: The default value.
    ///   - label: What a customizer calls the parameter.
    ///   - unit: What a customizer shows after the number, such as `"mm"` or `"pcs"`.
    ///   - description: A short explanation of what the parameter controls, shown by customizers.
    ///   - fileID: Where the parameter is declared, which identifies it. Leave this at its default.
    ///   - line: Where the parameter is declared, which identifies it. Leave this at its default.
    ///   - column: Where the parameter is declared, which identifies it. Leave this at its default.
    public init(
        wrappedValue: Value,
        _ label: String,
        unit: String,
        description: String? = nil,
        fileID: String = #fileID,
        line: Int = #line,
        column: Int = #column
    ) where Value: NumericParameterValue {
        self.init(label: label, defaultValue: wrappedValue, description: description, minimum: nil, maximum: nil, step: nil,
                  unit: unit, key: ParameterDescriptor.key(label: label, fileID: fileID, line: line, column: column))
    }

    /// Creates a number parameter with a label, a default value, a range for customizers to offer
    /// and a unit they show after it.
    ///
    /// ```swift
    /// @Parameter("Height", in: 10...50, step: 0.5, unit: "mm", description: "Height of the plate")
    /// var height = 20.0
    /// ```
    ///
    /// - Parameters:
    ///   - wrappedValue: The default value.
    ///   - label: What a customizer calls the parameter.
    ///   - range: The values a customizer offers.
    ///   - step: The increment a customizer steps the value by.
    ///   - unit: What a customizer shows after the number, such as `"mm"` or `"pcs"`.
    ///   - description: A short explanation of what the parameter controls, shown by customizers.
    ///   - fileID: Where the parameter is declared, which identifies it. Leave this at its default.
    ///   - line: Where the parameter is declared, which identifies it. Leave this at its default.
    ///   - column: Where the parameter is declared, which identifies it. Leave this at its default.
    public init(
        wrappedValue: Value,
        _ label: String,
        in range: ClosedRange<Value>,
        step: Value? = nil,
        unit: String,
        description: String? = nil,
        fileID: String = #fileID,
        line: Int = #line,
        column: Int = #column
    ) where Value: NumericParameterValue {
        self.init(label: label, defaultValue: wrappedValue, description: description,
                  minimum: range.lowerBound, maximum: range.upperBound, step: step, unit: unit,
                  key: ParameterDescriptor.key(label: label, fileID: fileID, line: line, column: column))
    }

    /// Creates a text parameter with a label, a default value, and how a customizer lets visitors
    /// enter it.
    ///
    /// ```swift
    /// @Parameter("Label", multiline: true, maxLength: 60) var text = "Spices"
    /// ```
    ///
    /// - Parameters:
    ///   - wrappedValue: The default value.
    ///   - label: What a customizer calls the parameter.
    ///   - multiline: Whether a customizer offers a text box with several lines instead of a single line.
    ///   - maxLength: The most characters a customizer lets a visitor enter, if there's a limit.
    ///   - description: A short explanation of what the parameter controls, shown by customizers.
    ///   - fileID: Where the parameter is declared, which identifies it. Leave this at its default.
    ///   - line: Where the parameter is declared, which identifies it. Leave this at its default.
    ///   - column: Where the parameter is declared, which identifies it. Leave this at its default.
    public init(
        wrappedValue: Value,
        _ label: String,
        multiline: Bool,
        maxLength: Int? = nil,
        description: String? = nil,
        fileID: String = #fileID,
        line: Int = #line,
        column: Int = #column
    ) where Value == String {
        self.init(label: label, defaultValue: wrappedValue, description: description, minimum: nil, maximum: nil, step: nil,
                  unit: nil, multiline: multiline, maxLength: maxLength,
                  key: ParameterDescriptor.key(label: label, fileID: fileID, line: line, column: column))
    }

    /// Creates a single-line text parameter with a label, a default value, and the most characters
    /// a customizer lets visitors enter.
    ///
    /// ```swift
    /// @Parameter("Name", maxLength: 12) var name = "Ada"
    /// ```
    ///
    /// - Parameters:
    ///   - wrappedValue: The default value.
    ///   - label: What a customizer calls the parameter.
    ///   - maxLength: The most characters a customizer lets a visitor enter.
    ///   - description: A short explanation of what the parameter controls, shown by customizers.
    ///   - fileID: Where the parameter is declared, which identifies it. Leave this at its default.
    ///   - line: Where the parameter is declared, which identifies it. Leave this at its default.
    ///   - column: Where the parameter is declared, which identifies it. Leave this at its default.
    public init(
        wrappedValue: Value,
        _ label: String,
        maxLength: Int,
        description: String? = nil,
        fileID: String = #fileID,
        line: Int = #line,
        column: Int = #column
    ) where Value == String {
        self.init(label: label, defaultValue: wrappedValue, description: description, minimum: nil, maximum: nil, step: nil,
                  unit: nil, multiline: false, maxLength: maxLength,
                  key: ParameterDescriptor.key(label: label, fileID: fileID, line: line, column: column))
    }

    /// Creates a vector parameter with a label, a default value, and a range, step and unit that
    /// customizers apply to every axis.
    ///
    /// ```swift
    /// @Parameter("Size", in: 1...200, step: 0.5, unit: "mm", axisLabels: ("W", "D", "H"))
    /// var size = Vector3D(40, 30, 12)
    /// ```
    ///
    /// - Parameters:
    ///   - wrappedValue: The default value.
    ///   - label: What a customizer calls the parameter.
    ///   - range: The values a customizer offers for each axis.
    ///   - step: The increment a customizer steps each axis by.
    ///   - unit: What a customizer shows after the fields, such as `"mm"`.
    ///   - axisLabels: What a customizer calls each axis's field, in place of X, Y and Z.
    ///   - description: A short explanation of what the parameter controls, shown by customizers.
    ///   - fileID: Where the parameter is declared, which identifies it. Leave this at its default.
    ///   - line: Where the parameter is declared, which identifies it. Leave this at its default.
    ///   - column: Where the parameter is declared, which identifies it. Leave this at its default.
    public init(
        wrappedValue: Value,
        _ label: String,
        in range: ClosedRange<Double>,
        step: Double? = nil,
        unit: String? = nil,
        axisLabels: Value.AxisLabels? = nil,
        description: String? = nil,
        fileID: String = #fileID,
        line: Int = #line,
        column: Int = #column
    ) where Value: VectorParameterValue {
        self.init(label: label, defaultValue: wrappedValue, description: description,
                  minimum: Value(range.lowerBound), maximum: Value(range.upperBound), step: step.map(Value.init),
                  unit: unit, axisLabels: axisLabels.map(Value.axisLabelList),
                  key: ParameterDescriptor.key(label: label, fileID: fileID, line: line, column: column))
    }

    /// Creates a vector parameter with a label, a default value, and a range for each axis.
    ///
    /// ```swift
    /// @Parameter("Offset", minimum: [-10, 0], maximum: [10, 5], unit: "mm")
    /// var offset = Vector2D(0, 2)
    /// ```
    ///
    /// - Parameters:
    ///   - wrappedValue: The default value.
    ///   - label: What a customizer calls the parameter.
    ///   - minimum: The smallest value a customizer offers for each axis.
    ///   - maximum: The largest value a customizer offers for each axis.
    ///   - step: The increment a customizer steps each axis by.
    ///   - unit: What a customizer shows after the fields, such as `"mm"`.
    ///   - axisLabels: What a customizer calls each axis's field, in place of X, Y and Z.
    ///   - description: A short explanation of what the parameter controls, shown by customizers.
    ///   - fileID: Where the parameter is declared, which identifies it. Leave this at its default.
    ///   - line: Where the parameter is declared, which identifies it. Leave this at its default.
    ///   - column: Where the parameter is declared, which identifies it. Leave this at its default.
    public init(
        wrappedValue: Value,
        _ label: String,
        minimum: Value,
        maximum: Value,
        step: Double? = nil,
        unit: String? = nil,
        axisLabels: Value.AxisLabels? = nil,
        description: String? = nil,
        fileID: String = #fileID,
        line: Int = #line,
        column: Int = #column
    ) where Value: VectorParameterValue {
        self.init(label: label, defaultValue: wrappedValue, description: description,
                  minimum: minimum, maximum: maximum, step: step.map(Value.init),
                  unit: unit, axisLabels: axisLabels.map(Value.axisLabelList),
                  key: ParameterDescriptor.key(label: label, fileID: fileID, line: line, column: column))
    }

    /// Creates a vector parameter with a label, a default value, and how a customizer presents its
    /// fields.
    ///
    /// ```swift
    /// @Parameter("Size", unit: "mm", axisLabels: ("Width", "Height")) var size = Vector2D(60, 40)
    /// ```
    ///
    /// - Parameters:
    ///   - wrappedValue: The default value.
    ///   - label: What a customizer calls the parameter.
    ///   - step: The increment a customizer steps each axis by.
    ///   - unit: What a customizer shows after the fields, such as `"mm"`.
    ///   - axisLabels: What a customizer calls each axis's field, in place of X, Y and Z.
    ///   - description: A short explanation of what the parameter controls, shown by customizers.
    ///   - fileID: Where the parameter is declared, which identifies it. Leave this at its default.
    ///   - line: Where the parameter is declared, which identifies it. Leave this at its default.
    ///   - column: Where the parameter is declared, which identifies it. Leave this at its default.
    public init(
        wrappedValue: Value,
        _ label: String,
        step: Double? = nil,
        unit: String? = nil,
        axisLabels: Value.AxisLabels? = nil,
        description: String? = nil,
        fileID: String = #fileID,
        line: Int = #line,
        column: Int = #column
    ) where Value: VectorParameterValue {
        self.init(label: label, defaultValue: wrappedValue, description: description,
                  minimum: nil, maximum: nil, step: step.map(Value.init),
                  unit: unit, axisLabels: axisLabels.map(Value.axisLabelList),
                  key: ParameterDescriptor.key(label: label, fileID: fileID, line: line, column: column))
    }

    private init(
        label: String, defaultValue: Value, description: String?, minimum: Value?, maximum: Value?, step: Value?,
        unit: String?, multiline: Bool = false, maxLength: Int? = nil, axisLabels: [String]? = nil, key: String
    ) {
        self.label = label
        self.key = key
        self.defaultValue = defaultValue
        self.description = description
        self.minimum = minimum
        self.maximum = maximum
        self.step = step
        self.unit = unit
        self.multiline = multiline
        self.maxLength = maxLength
        self.axisLabels = axisLabels
        ParameterRecorder.current?.recordDeclaration(descriptor)
    }

    public var wrappedValue: Value {
        ParameterRecorder.current?.record(descriptor)
        return EnvironmentValues.current.parameterValue(key, label: label) ?? defaultValue
    }

    /// The parameter's value in an environment: the one a customizer chose, or the default.
    internal func value(in environment: EnvironmentValues) -> Value {
        environment.parameterValues[key].flatMap(Value.init(parameterString:)) ?? defaultValue
    }

    internal var descriptor: ParameterDescriptor {
        ParameterDescriptor(
            key: key,
            label: label,
            kind: ParameterKind(Value.self),
            defaultValue: defaultValue.parameterString,
            minimum: minimum?.parameterString,
            maximum: maximum?.parameterString,
            step: step?.parameterString,
            unit: unit,
            description: description,
            multiline: multiline,
            maxLength: maxLength,
            axisLabels: axisLabels
        )
    }
}

// A `CachedGeometry` with a parameter is cached by the parameter's current value, so that choosing
// another value builds it again
extension Parameter: _EnvironmentCacheKeyReadable {
    func cacheKeyValue(in environment: EnvironmentValues) -> AnyCacheKey {
        AnyCacheKey(value(in: environment).parameterString)
    }
}
